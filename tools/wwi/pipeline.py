"""Build the local WWI warehouse, financial controls and portable CSV partitions."""

import argparse
import csv
import hashlib
import json
from pathlib import Path
import re
import sqlite3

import ingest

HERE = Path(__file__).resolve().parent
OUT = HERE.parents[1] / 'artifacts' / 'wwi'
MONEY = {
    'GrossAmount', 'CreditAmount', 'TaxAmount', 'InvoiceProfit', 'ReturnAmount',
    'DiscountAmount', 'RebateAmount', 'ExTaxAmount', 'PostedAmount', 'OpenAmount',
    'BookedAmount', 'ExpectedSpend', 'CostAmount',
}
DIMENSIONS = {
    'Calendar': 'DateKey', 'Product': 'ProductKey', 'Customer': 'CustomerKey',
    'Geography': 'CityKey', 'Account': 'AccountKey', 'Posting': 'TypeKey',
    'Seller': 'SellerKey', 'Supplier': 'SupplierKey',
}
FACTS = {
    'Sales': 'LineKey', 'Adjustments': 'LineKey', 'Orders': 'OrderLineKey',
    'Receivables': 'EntryKey', 'Purchases': 'PurchaseLineKey',
    'Movements': 'MovementKey', 'Inventory': 'ProductKey',
}


def scalar(db, sql):
    return db.execute(sql).fetchone()[0]


def transform(db):
    """Record the actual table reads as SQLite compiles each materialization."""
    inputs = {}
    reads = set()

    def record(action, table, column, database, trigger):
        if action == sqlite3.SQLITE_READ and table and not table.startswith('sqlite_'):
            reads.add(table)
        return sqlite3.SQLITE_OK

    sql = (HERE / 'transform.sql').read_text()
    db.set_authorizer(record)
    try:
        statement = ''
        for line in sql.splitlines(keepends=True):
            statement += line
            if not sqlite3.complete_statement(statement):
                continue
            reads.clear()
            db.execute(statement)
            target = re.search(r'CREATE TABLE (\w+)', statement)
            if target:
                name = target.group(1)
                inputs[name] = sorted(reads - {name})
            statement = ''
    finally:
        db.set_authorizer(None)
    for name, key in (DIMENSIONS | FACTS).items():
        db.execute(f'CREATE UNIQUE INDEX key_{name} ON gold_{name}({key})')
    return inputs


def describe(db):
    """Export only typed dimensional tables. Money conversion never uses a float."""
    tables = {}
    for name, key in (DIMENSIONS | FACTS).items():
        headers = [r[1] for r in db.execute(f'PRAGMA table_info(gold_{name})')]
        fields = {}
        for column in headers:
            if column in MONEY:
                kind = 'decimal'
            elif column == 'DateKey':
                kind = 'dateTime'
            elif column.endswith('Key') or name in FACTS or column in ('Year', 'FiscalYear'):
                kind = 'int64'
            else:
                kind = 'string'
            fields[column] = kind
        tables[name] = dict(
            key=key, columns=fields,
            relationships={col: dim for dim, col in DIMENSIONS.items()
                           if col in fields and name != dim},
        )
    return tables


def export(db, destination, tables):
    destination.mkdir(exist_ok=True, parents=True)
    for name, table in tables.items():
        with (destination / f'{name}.csv').open('w', newline='', encoding='utf-8') as handle:
            writer = csv.writer(handle)
            writer.writerow(table['columns'])
            query = f"SELECT * FROM gold_{name} ORDER BY {table['key']}"
            amounts = [i for i, column in enumerate(table['columns']) if column in MONEY]
            for values in db.execute(query):
                row = list(values)
                for i in amounts:
                    value = row[i]
                    if not isinstance(value, int):
                        raise ValueError(f'Invalid money in {name}, row {row[0]}')
                    row[i] = ('-' if value < 0 else '') + f'{abs(value)//100}.{abs(value)%100:02}'
                writer.writerow(row)


def reconcile(db, tables):
    checks = []

    def check(label, query, expected=0, unit='rows', *, reference=False):
        actual = scalar(db, query)
        if actual is None or expected is None:
            raise ValueError(f'Missing evidence for {label}')
        checks.append(dict(name=label, actual=actual, expected=expected,
                           unit=unit, reference=reference))

    for target, source in [('Sales', 'InvoiceLines'), ('Orders', 'OrderLines'),
                           ('Receivables', 'CustomerTransactions'), ('Purchases', 'PurchaseOrderLines'),
                           ('Movements', 'StockItemTransactions'), ('Inventory', 'StockItemHoldings')]:
        check(f'{target} · source to fact', f'SELECT count(*) FROM gold_{target}',
              scalar(db, f'SELECT count(*) FROM raw_{source}'))
    check('Adjustment register to fact', 'SELECT count(*) FROM gold_Adjustments',
          scalar(db, 'SELECT count(*) FROM supplement_Register'))
    check('Invoice price × units plus tax', '''
        SELECT count(*) FROM raw_InvoiceLines
        WHERE UnitPrice IS NULL OR UnitPrice * Quantity + TaxAmount <> ExtendedPrice''')
    check('Credit note signs', '''
        SELECT count(*) FROM silver_Invoices
        WHERE (Amount < 0 AND IsCreditNote = 0) OR (Amount > 0 AND IsCreditNote = 1)''')
    check('Orders to invoices · product totals', '''
        WITH orders AS (
            SELECT OrderNumber, ProductKey, sum(BookedAmount) AS amount, sum(OrderedUnits) AS qty
            FROM gold_Orders GROUP BY 1,2
        ), invoices AS (
            SELECT OrderID, StockItemID, sum(Amount) AS amount, sum(Quantity) AS qty
            FROM silver_Invoices WHERE IsCreditNote = 0 GROUP BY 1,2
        )
        SELECT count(*) FROM invoices i LEFT JOIN orders o
        ON o.OrderNumber = i.OrderID AND o.ProductKey = i.StockItemID
        WHERE o.OrderNumber IS NULL OR i.amount <> o.amount OR i.qty <> o.qty''')
    check('Invoice units to stock issues', '''
        WITH movement AS (
          SELECT InvoiceID, StockItemID, Quantity FROM raw_InvoiceLines
          UNION ALL SELECT InvoiceID, StockItemID, Quantity FROM raw_StockItemTransactions
            WHERE InvoiceID IS NOT NULL
        )
        SELECT count(*) FROM (SELECT InvoiceID, StockItemID FROM movement
          GROUP BY 1,2 HAVING sum(Quantity) <> 0)''')
    check('Invoice headers without lines', '''
        SELECT count(*) FROM raw_Invoices LEFT JOIN
        (SELECT DISTINCT InvoiceID FROM raw_InvoiceLines) l USING (InvoiceID) WHERE l.InvoiceID IS NULL''')
    check('Invoice to ledger · unmatched documents', '''
        SELECT count(*) FROM (
          SELECT InvoiceID FROM raw_CustomerTransactions WHERE InvoiceID IS NOT NULL
          GROUP BY InvoiceID HAVING count(*) <> 1 OR InvoiceID NOT IN (SELECT InvoiceID FROM raw_Invoices)
        )''')
    check('Invoice to ledger · tax, value and account', '''
        WITH lines AS (
          SELECT InvoiceNumber, AccountKey, DateKey, sum(GrossAmount-CreditAmount) AS amount,
                 sum(TaxAmount) AS tax FROM gold_Sales GROUP BY InvoiceNumber, AccountKey, DateKey
        )
        SELECT count(*) FROM lines l LEFT JOIN gold_Receivables t USING (InvoiceNumber)
        WHERE t.EntryKey IS NULL OR l.tax <> t.TaxAmount OR l.amount <> t.ExTaxAmount
          OR l.tax + l.amount <> t.PostedAmount OR l.AccountKey <> t.AccountKey
          OR l.DateKey <> t.DateKey''')
    check('Adjustments without a matching invoice line', '''
        SELECT count(*) FROM gold_Adjustments a LEFT JOIN gold_Sales s
          USING (LineKey, DateKey, AccountKey, CustomerKey, ProductKey, SellerKey)
        WHERE s.LineKey IS NULL OR a.DiscountAmount + a.RebateAmount + a.ReturnAmount > s.GrossAmount
        OR min(a.DiscountAmount,a.RebateAmount,a.ReturnAmount) < 0''')
    for name, table in tables.items():
        if scalar(db, f"SELECT count(*) FROM gold_{name} WHERE {table['key']} IS NULL"):
            raise ValueError(f'Missing primary key in {name}')
        joins = table['relationships']
        if joins:
            checks_sql = ' OR '.join(f'{col} IS NULL OR {col} NOT IN (SELECT {col} FROM gold_{dim})'
                                     for col, dim in joins.items())
            check(f'{name} · unmatched dimension keys', f'SELECT count(*) FROM gold_{name} WHERE {checks_sql}')
    net = scalar(db, 'SELECT sum(AmountExcludingTax) FROM raw_CustomerTransactions WHERE InvoiceID IS NOT NULL')
    deductions = scalar(db, 'SELECT sum(ReturnAmount+DiscountAmount+RebateAmount) FROM supplement_Register')
    check('Net Revenue · ledger less adjustments', 'SELECT sum(NetRevenue) FROM revenue',
          net - deductions, 'cents')
    check('Sales less Finance · omitted rebates', 'SELECT sum(SalesRevenue-NetRevenue) FROM revenue',
          scalar(db, 'SELECT sum(RebateAmount) FROM supplement_Register'), 'cents')
    check('WWI reference warehouse · invoice lines', 'SELECT count(*) FROM gold_Sales',
          scalar(db, 'SELECT count(*) FROM raw_DWSale'), reference=True)
    check('WWI reference warehouse · ex-tax total', 'SELECT sum(GrossAmount-CreditAmount) FROM gold_Sales',
          scalar(db, 'SELECT sum(TotalExcludingTax) FROM raw_DWSale'), 'cents', reference=True)
    check('WWI reference warehouse · per invoice', '''
        WITH invoices AS (
          SELECT InvoiceNumber, DateKey, sum(Units) units, sum(GrossAmount-CreditAmount) amount,
                 sum(TaxAmount) tax, sum(InvoiceProfit) profit FROM gold_Sales GROUP BY 1,2
        ), warehouse AS (
          SELECT WWIInvoiceID, InvoiceDateKey, sum(Quantity) units, sum(TotalExcludingTax) amount,
                 sum(TaxAmount) tax, sum(Profit) profit FROM raw_DWSale GROUP BY 1,2
        )
        SELECT count(*) FROM invoices i LEFT JOIN warehouse w
          ON i.InvoiceNumber=w.WWIInvoiceID AND i.DateKey=w.InvoiceDateKey
        WHERE w.WWIInvoiceID IS NULL OR i.units<>w.units OR i.tax<>w.tax OR i.profit<>w.profit
           OR i.amount<>w.amount''', reference=True)
    failed = [c for c in checks if c['actual'] != c['expected']]
    if failed:
        raise ValueError(f'Reconciliation failed: {failed}')
    return checks


def snapshot(db, inputs, tables):
    checks = reconcile(db, tables)
    grouped = db.execute('''
        SELECT substr(DateKey,1,7), Territory, count(*), count(DISTINCT InvoiceNumber),
               sum(GrossAmount), sum(Returns), sum(Discounts), sum(Rebates),
               sum(SalesRevenue), sum(NetRevenue), sum(TaxAmount)
        FROM revenue JOIN gold_Customer USING (CustomerKey) JOIN gold_Geography USING (CityKey)
        GROUP BY 1,2 ORDER BY 1,2''').fetchall()
    if sum(r[9] for r in grouped) != scalar(db, 'SELECT sum(NetRevenue) FROM revenue'):
        raise ValueError('Territory totals do not tie to the fact table')
    dates = db.execute('SELECT min(InvoiceDate),max(InvoiceDate) FROM raw_Invoices').fetchone()
    counts = {t: scalar(db, f'SELECT count(*) FROM "{t}"')
              for (t,) in db.execute("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name")}
    return dict(start=dates[0], end=dates[1], checks=checks, rows=grouped, counts=counts,
                inputs=inputs, tables=tables,
                credits=scalar(db, 'SELECT count(*) FROM raw_Invoices WHERE IsCreditNote = 1'),
                transformHash=hashlib.sha256((HERE / 'transform.sql').read_bytes()).hexdigest())


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--offline', action='store_true', help='Require both sample archives in the local cache')
    args = parser.parse_args()
    if args.offline and any(not (OUT / name).is_file() for name in ingest.ARCHIVES):
        parser.error('Missing WWI archives. Run npm run wwi:build once with network access.')
    OUT.mkdir(parents=True, exist_ok=True)
    with sqlite3.connect(':memory:') as db:
        source = ingest.load(db, OUT)
        inputs = transform(db)
        tables = describe(db)
        data = dict(snapshot(db, inputs, tables), source=source)
        export(db, OUT / 'PowerBI' / 'data', tables)
        db.commit()
        with sqlite3.connect(OUT / 'warehouse.sqlite') as warehouse:
            db.backup(warehouse)
        (OUT / 'pipeline.json').write_text(json.dumps(data, indent=2) + '\n')
        print(f"Reconciled {data['counts']['gold_Sales']:,} lines, {len(data['checks'])} checks.")


if __name__ == '__main__':
    main()
