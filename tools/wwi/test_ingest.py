"""Unit tests run offline. Cached sample archives enable the integration test."""
from datetime import date
from hashlib import sha256
from io import BytesIO
from pathlib import Path
import sqlite3
import unittest
from unittest.mock import Mock, patch

import ingest
import pipeline


def decimal(units: int, scale: int = 2) -> bytes:
    return bytes((19, 18, scale, int(units >= 0))) + abs(units).to_bytes(16, 'little')


class NativeReaderTests(unittest.TestCase):
    def test_nullable_integer_preserves_following_field(self):
        schema = [ingest.Column('ID', 'int', True), ingest.Column('Quantity', 'int', False)]
        data = b'\xff' + (35).to_bytes(4, 'little', signed=True)
        self.assertEqual(list(ingest.records(data, schema, ['ID', 'Quantity'])), [(None, 35)])

    def test_nonnullable_bit_has_native_length_prefix(self):
        schema = [ingest.Column('IsCreditNote', 'bit', False), ingest.Column('ID', 'int', False)]
        data = b'\x01\x00' + (7).to_bytes(4, 'little')
        self.assertEqual(list(ingest.records(data, schema, ['IsCreditNote', 'ID'])), [(0, 7)])

    def test_money_uses_exact_signed_cents(self):
        column = ingest.Column('Amount', 'decimal', False, 2)
        self.assertEqual(ingest.Reader(decimal(-198775)).read(column), -198775)
        self.assertEqual(ingest.Reader(decimal(1)).read(column), 1)
        self.assertEqual(ingest.Reader(b'\xff').read(column), None)

    def test_movement_quantity_keeps_native_units(self):
        column = ingest.Column('Quantity', 'decimal', False, 3)
        self.assertEqual(ingest.Reader(decimal(-360000, 3)).read(column), -360)
        with self.assertRaisesRegex(ValueError, 'Fractional non-monetary'):
            ingest.Reader(decimal(1001, 3)).read(column)

    def test_date_and_datetime2(self):
        days = (date(2016, 5, 31) - date(1, 1, 1)).days.to_bytes(3, 'little')
        self.assertEqual(ingest.Reader(days).read(ingest.Column('Date', 'date', False)), '2016-05-31')
        self.assertEqual(ingest.Reader(b'\x00' * 5 + days).read(ingest.Column('When', 'datetime2', False, 7)), '2016-05-31')

    def test_nvarchar_max_length_and_null(self):
        column = ingest.Column('Name', 'nvarchar', True, maximum=True)
        payload = 'Wide World Importers'.encode('utf-16-le')
        self.assertEqual(ingest.Reader(len(payload).to_bytes(8, 'little') + payload).read(column), 'Wide World Importers')
        self.assertIsNone(ingest.Reader(b'\xff' * 8).read(column))

    def test_truncation_and_type_mismatch_fail(self):
        with self.assertRaisesRegex(ValueError, 'Truncated'):
            ingest.Reader(b'\x00').read(ingest.Column('ID', 'int', False))
        with self.assertRaisesRegex(ValueError, 'Invalid BCP size'):
            ingest.Reader(b'\x03\x00\x00\x00').read(ingest.Column('ID', 'int', True))
        with self.assertRaisesRegex(ValueError, 'Unexpected native decimal'):
            ingest.Reader(decimal(100, 3)).read(ingest.Column('Amount', 'decimal', False, 2))

    def test_checksum_rejects_corruption(self):
        path = Mock()
        path.name = 'test.bacpac'
        path.open.return_value = BytesIO(b'actual archive')
        with self.assertRaisesRegex(ValueError, 'checksum mismatch'):
            ingest.verify_archive(path, sha256(b'corrupted archive').hexdigest())

    def test_partial_import_rolls_back_existing_raw_tables(self):
        db = sqlite3.connect(':memory:')
        self.addCleanup(db.close)
        db.executescript('CREATE TABLE raw_Items (ID INTEGER); INSERT INTO raw_Items VALUES (99); CREATE TABLE unrelated (ID INTEGER); INSERT INTO unrelated VALUES (7);')
        archive = Mock()
        archive.read.return_value = b'ignored'
        archive.namelist.return_value = ['Data/Sales.Items/TableData-000-00000.BCP']
        archive.__enter__ = Mock(return_value=archive)
        archive.__exit__ = Mock(return_value=False)

        def partial_rows(*args):
            yield (1,)
            raise ValueError('truncated record')

        with patch.object(ingest, 'ARCHIVES', {'sample.bacpac': 'digest'}), \
                patch.object(ingest, 'TABLES', [('Sales.Items', 'raw_Items', 'ID')]), \
                patch.object(ingest, 'archive_path', return_value=Path('ignored')), \
                patch.object(ingest, 'ZipFile', return_value=archive), \
                patch.object(ingest, 'columns', return_value=[ingest.Column('ID', 'int', False)]), \
                patch.object(ingest, 'records', side_effect=partial_rows):
            with self.assertRaisesRegex(ValueError, 'WWI ingestion failed.*truncated record'):
                ingest.load(db, Path('ignored'))
        self.assertEqual(db.execute('SELECT ID FROM raw_Items').fetchall(), [(99,)])
        self.assertEqual(db.execute('SELECT ID FROM unrelated').fetchall(), [(7,)])


CACHE = Path(__file__).resolve().parents[2] / 'artifacts' / 'wwi'


@unittest.skipUnless(all((CACHE / name).exists() for name in ingest.ARCHIVES), 'WWI archives are not cached')
class SampleIngestionTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.db = sqlite3.connect(':memory:')
        cls.evidence = ingest.load(cls.db, CACHE)

    @classmethod
    def tearDownClass(cls):
        cls.db.close()

    def scalar(self, statement):
        return self.db.execute(statement).fetchone()[0]

    def test_pipeline_reconciliation_and_cent_discrepancy(self):
        db = self.db
        db.execute('SAVEPOINT integration')
        try:
            inputs = pipeline.transform(db)
            tables = pipeline.describe(db)
            data = pipeline.snapshot(db, inputs, tables)
            self.assertEqual(len(data['checks']), 28)
            self.assertEqual(sum(r[9] for r in data['rows']), 16753773510)
            self.assertEqual(sum(r[8]-r[9] for r in data['rows']), 84851450)
            self.assertEqual(inputs['gold_Sales'], ['silver_Invoices'])
            self.assertEqual(inputs['silver_Invoices'], ['raw_InvoiceLines', 'raw_Invoices'])
            self.assertEqual(self.scalar('SELECT count(*) FROM gold_Adjustments WHERE ReturnAmount>0 AND DiscountAmount+RebateAmount>0'), 0)
            # Transfer a cent between invoices. The aggregate would still balance.
            db.execute("""UPDATE gold_Receivables SET ExTaxAmount=ExTaxAmount+
                          CASE WHEN InvoiceNumber=1 THEN 1 ELSE -1 END WHERE InvoiceNumber IN (1,2)""")
            self.assertEqual(self.scalar('SELECT changes()'), 2)
            with self.assertRaisesRegex(ValueError, 'Invoice to ledger'):
                pipeline.reconcile(db, tables)
        finally:
            db.execute('ROLLBACK TO integration')
            db.execute('RELEASE integration')

    def test_official_record_counts(self):
        self.assertEqual(len(self.evidence['tables']), 19)
        self.assertEqual(self.scalar('SELECT COUNT(*) FROM raw_InvoiceLines'), 228265)
        self.assertEqual(self.scalar('SELECT COUNT(*) FROM raw_Invoices'), 70510)
        self.assertEqual(self.scalar('SELECT COUNT(*) FROM raw_DWSale'), 228265)
        self.assertEqual(self.scalar('SELECT MIN(InvoiceDate) FROM raw_Invoices'), '2013-01-01')
        self.assertEqual(self.scalar('SELECT MAX(InvoiceDate) FROM raw_Invoices'), '2016-05-31')

    def test_source_ledger_and_warehouse_agree_in_cents(self):
        source = self.scalar('SELECT SUM(ExtendedPrice-TaxAmount) FROM raw_InvoiceLines')
        ledger = self.scalar('SELECT SUM(AmountExcludingTax) FROM raw_CustomerTransactions WHERE TransactionTypeID=1')
        warehouse = self.scalar('SELECT SUM(TotalExcludingTax) FROM raw_DWSale')
        self.assertEqual(source, 17226134120)
        self.assertEqual(source, ledger)
        self.assertEqual(source, warehouse)
        self.assertEqual(self.scalar('SELECT SUM(Quantity*UnitPrice) FROM raw_InvoiceLines'), source)
        self.assertEqual(self.scalar('SELECT SUM(TaxAmount) FROM raw_InvoiceLines'), 2578209825)
        self.assertEqual(self.scalar('SELECT SUM(LineProfit) FROM raw_InvoiceLines'), 8572918090)

    def test_join_completeness_and_invoice_totals(self):
        self.assertEqual(self.scalar('SELECT COUNT(*) FROM raw_InvoiceLines l LEFT JOIN raw_Invoices i ON i.InvoiceID=l.InvoiceID WHERE i.InvoiceID IS NULL'), 0)
        self.assertEqual(self.scalar('SELECT COUNT(*) FROM raw_Invoices i LEFT JOIN raw_Customers c ON c.CustomerID=i.CustomerID WHERE c.CustomerID IS NULL'), 0)
        self.assertEqual(self.scalar('SELECT COUNT(*) FROM (SELECT l.InvoiceID FROM raw_InvoiceLines l JOIN raw_CustomerTransactions t ON t.InvoiceID=l.InvoiceID AND t.TransactionTypeID=1 GROUP BY l.InvoiceID HAVING SUM(l.ExtendedPrice-l.TaxAmount) != MAX(t.AmountExcludingTax))'), 0)

    def test_supplement_needs_and_business_units(self):
        self.assertEqual(self.scalar('SELECT SUM(IsCreditNote) FROM raw_Invoices'), 0)
        self.assertEqual(self.scalar('SELECT COUNT(*) FROM raw_CustomerTransactions WHERE TransactionTypeID=2'), 0)
        self.assertEqual(self.scalar('SELECT MIN(Quantity) FROM raw_StockItemTransactions'), -360)
        self.assertEqual(self.scalar('SELECT MAX(Quantity) FROM raw_StockItemTransactions'), 67368)

    def test_sensitive_attributes_are_excluded_and_transaction_stays_open(self):
        names = {row[1] for row in self.db.execute('PRAGMA table_info(raw_Customers)')}
        self.assertNotIn('PhoneNumber', names)
        self.assertNotIn('DeliveryAddressLine1', names)
        self.assertTrue(self.db.in_transaction)


if __name__ == '__main__':
    unittest.main()
