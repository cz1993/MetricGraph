-- The BACPAC loader projects only the columns used here. All monetary amounts are
-- integer cents until CSV export. WWI extended prices include tax and the invoice
-- price already reflects any pricing deal. Never deduct a list-price discount.
CREATE TABLE silver_Invoices AS
SELECT l.InvoiceLineID, i.InvoiceID, i.OrderID, i.InvoiceDate, i.CustomerID,
       i.BillToCustomerID, i.SalespersonPersonID, l.StockItemID,
       l.Quantity, l.UnitPrice, l.ExtendedPrice - l.TaxAmount AS Amount,
       l.TaxAmount, l.LineProfit, i.IsCreditNote
FROM raw_InvoiceLines l JOIN raw_Invoices i USING (InvoiceID);

-- A separate, deterministic, synthetic post-invoice register. Restrict returns
-- to snapshots without source credits. No overlapping allowances on a returned line.
CREATE TABLE supplement_Register AS
WITH eligible AS (
  SELECT *, CASE WHEN InvoiceLineID % 53 = 0
      AND NOT EXISTS (SELECT 1 FROM raw_Invoices WHERE IsCreditNote = 1)
      THEN 1 ELSE 0 END AS returned
  FROM silver_Invoices WHERE Amount > 0
)
SELECT InvoiceLineID, InvoiceDate, CustomerID, BillToCustomerID, StockItemID, SalespersonPersonID,
       CASE WHEN returned THEN Amount ELSE 0 END AS ReturnAmount,
       CASE WHEN NOT returned AND InvoiceID % 5 = 0 THEN (Amount * 2 + 50) / 100 ELSE 0 END AS DiscountAmount,
       CASE WHEN NOT returned AND CustomerID % 3 = 0 THEN (Amount * 15 + 500) / 1000 ELSE 0 END AS RebateAmount
FROM eligible WHERE returned OR InvoiceID % 5 = 0 OR CustomerID % 3 = 0;

CREATE TABLE silver_Orders AS
SELECT l.OrderLineID, o.OrderID, o.CustomerID, o.OrderDate, o.ExpectedDeliveryDate,
       o.BackorderOrderID, l.StockItemID, l.Quantity, l.PickedQuantity,
       l.UnitPrice * l.Quantity AS BookedAmount
FROM raw_OrderLines l JOIN raw_Orders o USING (OrderID);

CREATE TABLE silver_Ledger AS
SELECT t.CustomerTransactionID, t.InvoiceID, t.CustomerID, t.TransactionDate,
       t.TransactionTypeID, t.AmountExcludingTax, t.TaxAmount, t.TransactionAmount,
       t.OutstandingBalance
FROM raw_CustomerTransactions t;

CREATE TABLE gold_Sales AS
SELECT InvoiceLineID AS LineKey, InvoiceID AS InvoiceNumber, InvoiceDate AS DateKey,
       CustomerID AS CustomerKey, BillToCustomerID AS AccountKey, StockItemID AS ProductKey,
       SalespersonPersonID AS SellerKey, Quantity AS Units,
       max(Amount, 0) AS GrossAmount, max(-Amount, 0) AS CreditAmount,
       TaxAmount, LineProfit AS InvoiceProfit
FROM silver_Invoices;

CREATE TABLE gold_Adjustments AS
SELECT InvoiceLineID AS LineKey, InvoiceDate AS DateKey, CustomerID AS CustomerKey,
       BillToCustomerID AS AccountKey, StockItemID AS ProductKey,
       SalespersonPersonID AS SellerKey, ReturnAmount, DiscountAmount, RebateAmount
FROM supplement_Register;

CREATE TABLE gold_Receivables AS
SELECT CustomerTransactionID AS EntryKey, InvoiceID AS InvoiceNumber, CustomerID AS AccountKey,
       TransactionDate AS DateKey, TransactionTypeID AS TypeKey,
       AmountExcludingTax AS ExTaxAmount, TaxAmount, TransactionAmount AS PostedAmount,
       OutstandingBalance AS OpenAmount
FROM silver_Ledger;

CREATE TABLE gold_Orders AS
SELECT OrderLineID AS OrderLineKey, OrderID AS OrderNumber, OrderDate AS DateKey,
       CustomerID AS CustomerKey, StockItemID AS ProductKey, Quantity AS OrderedUnits,
       PickedQuantity AS PickedUnits, BookedAmount,
       CASE WHEN BackorderOrderID IS NOT NULL THEN 1 ELSE 0 END AS SplitOrder
FROM silver_Orders;

CREATE TABLE gold_Purchases AS
SELECT l.PurchaseOrderLineID AS PurchaseLineKey, p.PurchaseOrderID AS PurchaseNumber,
       p.SupplierID AS SupplierKey, p.OrderDate AS DateKey, l.StockItemID AS ProductKey,
       l.OrderedOuters AS PacksOrdered, l.ReceivedOuters AS PacksReceived,
       l.ExpectedUnitPricePerOuter * l.OrderedOuters AS ExpectedSpend
FROM raw_PurchaseOrderLines l JOIN raw_PurchaseOrders p USING (PurchaseOrderID);

CREATE TABLE gold_Movements AS
SELECT StockItemTransactionID AS MovementKey, StockItemID AS ProductKey,
       date(TransactionOccurredWhen) AS DateKey, TransactionTypeID AS TypeKey, Quantity AS UnitChange
FROM raw_StockItemTransactions;

CREATE TABLE gold_Inventory AS
SELECT StockItemID AS ProductKey, QuantityOnHand AS AvailableUnits, ReorderLevel,
       TargetStockLevel AS TargetUnits, LastCostPrice * QuantityOnHand AS CostAmount
FROM raw_StockItemHoldings;

CREATE TABLE gold_Customer AS
SELECT c.CustomerID AS CustomerKey, c.CustomerName AS Customer,
       cat.CustomerCategoryName AS Category, coalesce(b.BuyingGroupName, 'Independent') AS BuyingGroup,
       c.DeliveryCityID AS CityKey
FROM raw_Customers c JOIN raw_CustomerCategories cat USING (CustomerCategoryID)
LEFT JOIN raw_BuyingGroups b USING (BuyingGroupID);

CREATE TABLE gold_Geography AS
SELECT CityID AS CityKey, CityName AS City, StateProvinceName AS State, SalesTerritory AS Territory
FROM raw_Cities JOIN raw_StateProvinces USING (StateProvinceID)
WHERE CityID IN (SELECT DeliveryCityID FROM raw_Customers);

CREATE TABLE gold_Account AS
SELECT CustomerID AS AccountKey, CustomerName AS BillingAccount FROM raw_Customers;

CREATE TABLE gold_Product AS
SELECT StockItemID AS ProductKey, StockItemName AS Product, coalesce(ColorName, 'Unspecified') AS Colour,
       coalesce(Brand, 'Unbranded') AS Brand, coalesce(Size, 'Unspecified') AS Size
FROM raw_StockItems LEFT JOIN raw_Colors USING (ColorID);

CREATE TABLE gold_Supplier AS
SELECT SupplierID AS SupplierKey, SupplierName AS Supplier FROM raw_Suppliers;

CREATE TABLE gold_Posting AS
SELECT TransactionTypeID AS TypeKey, TransactionTypeName AS TransactionType FROM raw_TransactionTypes;

-- Keep real staff names out of the demonstration. Use the ID as the label.
CREATE TABLE gold_Seller AS
SELECT DISTINCT SalespersonPersonID AS SellerKey, 'Rep ' || SalespersonPersonID AS Representative
FROM raw_Invoices;

CREATE TABLE gold_Calendar AS
WITH RECURSIVE dates(d, last) AS (
  SELECT date(min(d), 'start of year'), date(max(d), 'start of year', '+1 year', '-1 day')
  FROM (SELECT InvoiceDate d FROM raw_Invoices UNION ALL SELECT OrderDate FROM raw_Orders
        UNION ALL SELECT TransactionDate FROM raw_CustomerTransactions
        UNION ALL SELECT OrderDate FROM raw_PurchaseOrders
        UNION ALL SELECT date(TransactionOccurredWhen) FROM raw_StockItemTransactions)
  UNION ALL SELECT date(d, '+1 day'), last FROM dates WHERE d < last
)
SELECT d AS DateKey, substr(d,1,7) AS Month, CAST(substr(d,1,4) AS INTEGER) AS Year,
       CAST(strftime('%Y', d, '+2 months') AS INTEGER) AS FiscalYear
FROM dates;

-- Model the two report definitions at line grain. An independent controls query
-- below uses only the raw ledger and register, never these calculated columns.
CREATE VIEW revenue AS
SELECT s.*, coalesce(a.ReturnAmount,0) + s.CreditAmount AS Returns,
       coalesce(a.DiscountAmount,0) AS Discounts, coalesce(a.RebateAmount,0) AS Rebates,
       s.GrossAmount - s.CreditAmount - coalesce(a.ReturnAmount,0)
         - coalesce(a.DiscountAmount,0) AS SalesRevenue,
       s.GrossAmount - s.CreditAmount - coalesce(a.ReturnAmount,0)
         - coalesce(a.DiscountAmount,0) - coalesce(a.RebateAmount,0) AS NetRevenue
FROM gold_Sales s LEFT JOIN gold_Adjustments a USING (LineKey);
