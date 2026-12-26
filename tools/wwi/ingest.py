"""Decode pinned Microsoft WWI BACPAC samples with Python's standard library.

Only explicitly listed business columns are retained. Monetary decimals become
integer cents, dates become ISO strings, and quantities retain their units.
"""
from __future__ import annotations

from dataclasses import dataclass
from datetime import date, timedelta
from hashlib import sha256
from pathlib import Path
import sqlite3
from urllib.request import urlopen
from xml.etree import ElementTree as ET
from zipfile import ZipFile

RELEASE = 'https://github.com/microsoft/sql-server-samples/releases/download/wide-world-importers-v1.0/'
ARCHIVES = {
    'WideWorldImporters-Standard.bacpac': '7e43c8ef5919ceebb8e9558e8ea8af755ca3c2745561e934951a2bbf942831ca',
    'WideWorldImportersDW-Standard.bacpac': '96e9b87dfe3665aefde12a2c4decb835982803470d7f224b988d8f512db2a6c5',
}
# Source name, SQLite name, retained columns. The first column is the source PK.
TABLES = [
    ('Sales.InvoiceLines', 'raw_InvoiceLines', 'InvoiceLineID InvoiceID StockItemID Quantity UnitPrice TaxAmount LineProfit ExtendedPrice'),
    ('Sales.Invoices', 'raw_Invoices', 'InvoiceID OrderID CustomerID BillToCustomerID InvoiceDate IsCreditNote SalespersonPersonID'),
    ('Sales.CustomerTransactions', 'raw_CustomerTransactions', 'CustomerTransactionID InvoiceID CustomerID TransactionDate TransactionTypeID AmountExcludingTax TaxAmount TransactionAmount OutstandingBalance FinalizationDate'),
    ('Sales.Orders', 'raw_Orders', 'OrderID CustomerID OrderDate ExpectedDeliveryDate BackorderOrderID SalespersonPersonID'),
    ('Sales.OrderLines', 'raw_OrderLines', 'OrderLineID OrderID StockItemID Quantity UnitPrice PickedQuantity'),
    ('Sales.Customers', 'raw_Customers', 'CustomerID CustomerName CustomerCategoryID DeliveryCityID BuyingGroupID BillToCustomerID'),
    ('Sales.CustomerCategories', 'raw_CustomerCategories', 'CustomerCategoryID CustomerCategoryName'),
    ('Warehouse.StockItems', 'raw_StockItems', 'StockItemID StockItemName SupplierID ColorID Brand Size QuantityPerOuter LeadTimeDays IsChillerStock UnitPrice RecommendedRetailPrice'),
    ('Application.Cities', 'raw_Cities', 'CityID CityName StateProvinceID'),
    ('Application.StateProvinces', 'raw_StateProvinces', 'StateProvinceID StateProvinceName SalesTerritory CountryID'),
    ('Warehouse.StockItemTransactions', 'raw_StockItemTransactions', 'StockItemTransactionID StockItemID TransactionTypeID CustomerID InvoiceID SupplierID PurchaseOrderID TransactionOccurredWhen Quantity'),
    ('Purchasing.PurchaseOrders', 'raw_PurchaseOrders', 'PurchaseOrderID SupplierID OrderDate ExpectedDeliveryDate IsOrderFinalized'),
    ('Purchasing.PurchaseOrderLines', 'raw_PurchaseOrderLines', 'PurchaseOrderLineID PurchaseOrderID StockItemID OrderedOuters ReceivedOuters ExpectedUnitPricePerOuter LastReceiptDate IsOrderLineFinalized'),
    ('Purchasing.Suppliers', 'raw_Suppliers', 'SupplierID SupplierName SupplierCategoryID DeliveryCityID'),
    ('Warehouse.StockItemHoldings', 'raw_StockItemHoldings', 'StockItemID QuantityOnHand LastStocktakeQuantity LastCostPrice ReorderLevel TargetStockLevel'),
    ('Sales.BuyingGroups', 'raw_BuyingGroups', 'BuyingGroupID BuyingGroupName'),
    ('Warehouse.Colors', 'raw_Colors', 'ColorID ColorName'),
    ('Application.TransactionTypes', 'raw_TransactionTypes', 'TransactionTypeID TransactionTypeName'),
    ('Fact.Sale', 'raw_DWSale', 'SaleKey WWIInvoiceID InvoiceDateKey Quantity TotalExcludingTax TaxAmount Profit TotalIncludingTax'),
]
NS = {'d': 'http://schemas.microsoft.com/sqlserver/dac/Serialization/2012/02'}


@dataclass(frozen=True)
class Column:
    name: str
    kind: str
    nullable: bool
    scale: int = 0
    maximum: bool = False


def columns(model: bytes, source: str) -> list[Column]:
    """Preserve physical order and exclude non-exported computed columns."""
    sql_name = '.'.join('[' + p + ']' for p in source.split('.'))
    root = ET.fromstring(model)
    table = next(e for e in root.findall('./d:Model/d:Element', NS)
                 if e.get('Type') == 'SqlTable' and e.get('Name') == sql_name)
    result = []
    for element in table.findall('./d:Relationship[@Name="Columns"]/d:Entry/d:Element', NS):
        if element.get('Type') != 'SqlSimpleColumn':
            continue
        props = {p.get('Name'): p.get('Value') for p in element.findall('./d:Property', NS)}
        spec = element.find('./d:Relationship[@Name="TypeSpecifier"]/d:Entry/d:Element', NS)
        if spec is None:
            raise ValueError('Missing column type in ' + source)
        type_props = {p.get('Name'): p.get('Value') for p in spec.findall('./d:Property', NS)}
        ref = spec.find('.//d:References', NS)
        assert ref is not None
        name = element.attrib['Name'].rsplit('.', 1)[-1].strip('[]')
        kind = ref.attrib['Name'].rsplit('.', 1)[-1].strip('[]')
        result.append(Column(name, kind, props.get('IsNullable') != 'False',
                             int(type_props.get('Scale') or 0), type_props.get('IsMax') == 'True'))
    return result


class Reader:
    """Strict native BCP reader for types in the pinned sample schemas."""
    def __init__(self, data: bytes):
        self.data = data
        self.offset = 0

    def take(self, size: int) -> bytes:
        if size < 0 or self.offset + size > len(self.data):
            raise ValueError(f'Truncated BCP field at byte {self.offset}, length {size}')
        value = self.data[self.offset:self.offset + size]
        self.offset += size
        return value

    def number(self, size: int, signed: bool = True) -> int:
        return int.from_bytes(self.take(size), 'little', signed=signed)

    def read(self, column: Column, selected: bool = True):
        kind = column.kind
        lengths = {'int': 4, 'bigint': 8, 'smallint': 2, 'tinyint': 1, 'bit': 1,
                   'date': 3, 'datetime': 8, 'smalldatetime': 4,
                   'uniqueidentifier': 16}
        if kind == 'datetime2':
            size = 6 if column.scale < 3 else 7 if column.scale < 5 else 8
        elif kind in lengths:
            size = lengths[kind]
        elif kind in ('decimal', 'numeric'):
            size = self.number(1)
            if size == -1:
                return None
        elif kind in ('nvarchar', 'nchar', 'varchar', 'char', 'varbinary', 'binary', 'geography', 'geometry'):
            size = self.number(8 if column.maximum or kind in ('geography', 'geometry') else 2)
            if size == -1:
                return None
        else:
            raise ValueError('Unsupported BCP type ' + kind)
        if (column.nullable and kind in (*lengths, 'datetime2')) or kind == 'bit':
            observed = self.number(1)
            if observed == -1:
                return None
            if observed != size:
                raise ValueError(f'Invalid BCP size {observed} for {column.name}, expected {size}')
        payload = self.take(size)
        if not selected:
            return None
        if kind in ('int', 'bigint', 'smallint', 'tinyint', 'bit'):
            return int.from_bytes(payload, 'little', signed=kind not in ('tinyint', 'bit'))
        if kind in ('decimal', 'numeric'):
            if len(payload) != 19 or payload[1] != column.scale or payload[2] not in (0, 1):
                raise ValueError('Unexpected native decimal encoding for ' + column.name)
            units = int.from_bytes(payload[3:], 'little') * (1 if payload[2] else -1)
            if column.scale == 2:
                return units
            factor = 10 ** column.scale
            if units % factor:
                raise ValueError('Fractional non-monetary value in ' + column.name)
            return units // factor
        if kind == 'date':
            return (date(1, 1, 1) + timedelta(days=int.from_bytes(payload, 'little'))).isoformat()
        if kind == 'datetime2':
            return (date(1, 1, 1) + timedelta(days=int.from_bytes(payload[-3:], 'little'))).isoformat()
        if kind in ('nvarchar', 'nchar'):
            return payload.decode('utf-16-le')
        if kind in ('varchar', 'char'):
            return payload.decode('cp1252')
        raise ValueError('Selected unsupported type ' + kind)


def records(data: bytes, schema: list[Column], selected: list[str]):
    indices = [next(i for i, c in enumerate(schema) if c.name.replace(' ', '') == name)
               for name in selected]
    requested = set(indices)
    reader = Reader(data)
    while reader.offset < len(data):
        row = [reader.read(c, i in requested) for i, c in enumerate(schema)]
        yield tuple(row[i] for i in indices)


def verify_archive(path: Path, expected: str) -> None:
    with path.open('rb') as stream:
        actual = sha256()
        for block in iter(lambda: stream.read(1024 * 1024), b''):
            actual.update(block)
    if actual.hexdigest() != expected:
        raise ValueError(f'WWI archive checksum mismatch for {path.name}')


def archive_path(cache: Path, name: str) -> Path:
    cache.mkdir(parents=True, exist_ok=True)
    path = cache / name
    if not path.exists():
        temporary = path.with_suffix('.download')
        try:
            with urlopen(RELEASE + name, timeout=90) as source, temporary.open('wb') as output:
                while block := source.read(1024 * 1024):
                    output.write(block)
            verify_archive(temporary, ARCHIVES[name])
            temporary.replace(path)
        finally:
            temporary.unlink(missing_ok=True)
    verify_archive(path, ARCHIVES[name])
    return path


def load(db: sqlite3.Connection, cache: Path) -> dict:
    """Verify the archives and atomically replace the declared raw tables.

    The caller owns commit/rollback. Existing unrelated tables are retained.
    Returned metadata records source identity, row counts and checksums.
    """
    paths = {name: archive_path(cache, name) for name in ARCHIVES}
    evidence = {'archives': [{'name': name, 'url': RELEASE + name, 'sha256': digest}
                             for name, digest in ARCHIVES.items()], 'tables': []}
    if not db.in_transaction:
        db.execute('BEGIN')
    db.execute('SAVEPOINT wwi_ingest')
    try:
        for archive_name, path in paths.items():
            with ZipFile(path) as archive:
                model = archive.read('model.xml')
                for source, target, names in TABLES:
                    if source.startswith('Fact.') != ('DW-' in archive_name):
                        continue
                    schema = columns(model, source)
                    selected = names.split()
                    column_by_name = {c.name.replace(' ', ''): c for c in schema}
                    definitions = []
                    for i, name in enumerate(selected):
                        column = column_by_name[name]
                        kind = 'TEXT' if column.kind in ('nvarchar', 'varchar', 'date', 'datetime2') else 'INTEGER'
                        definition = f'"{name}" {kind}'
                        if i == 0:
                            definition += ' PRIMARY KEY'
                        elif not column.nullable:
                            definition += ' NOT NULL'
                        definitions.append(definition)
                    db.execute(f'DROP TABLE IF EXISTS "{target}"')
                    db.execute(f'CREATE TABLE "{target}" ({", ".join(definitions)}) STRICT')
                    statement = f'INSERT INTO "{target}" VALUES ({", ".join("?" for _ in selected)})'
                    files = sorted(n for n in archive.namelist() if n.startswith('Data/' + source + '/') and n.endswith('.BCP'))
                    if not files:
                        raise ValueError('Missing BCP data for ' + source)
                    count = 0
                    for entry in files:
                        before = db.total_changes
                        try:
                            db.executemany(statement, records(archive.read(entry), schema, selected))
                        except (ValueError, sqlite3.Error) as error:
                            raise ValueError(f'WWI ingestion failed for {entry}: {error}') from error
                        count += db.total_changes - before
                    evidence['tables'].append({'source': source, 'table': target, 'rows': count,
                                               'columns': selected, 'origin': 'MICROSOFT_WWI_SAMPLE'})
        db.execute('RELEASE SAVEPOINT wwi_ingest')
    except Exception:
        db.execute('ROLLBACK TO SAVEPOINT wwi_ingest')
        db.execute('RELEASE SAVEPOINT wwi_ingest')
        raise
    return evidence
