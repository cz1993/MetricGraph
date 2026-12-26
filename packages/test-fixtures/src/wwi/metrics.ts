// Only additive, invoice-grain inputs enter the revenue bridge. Role-playing
// Account and Customer dimensions are deliberately distinct.
export const currency = '$#,0.00;($#,0.00);$0.00';
const count = '#,0';
const percent = '0.00%';
type Definition = [name: string, dax: string, format?: string, description?: string];
export type ModelName = 'finance' | 'sales' | 'operations';
export function definitions(model: ModelName): Record<string, Definition[]> {
  if (model === 'operations')
    return {
      Inventory: [
        [
          'Inventory Value',
          'SUM(Inventory[CostAmount])',
          currency,
          'Current stock at last recorded cost. This is a point-in-time snapshot.',
        ],
        ['On Hand', 'SUM(Inventory[AvailableUnits])', count],
        ['Target Stock', 'SUM(Inventory[TargetUnits])', count],
        ['Stock Gap', '[Target Stock] - [On Hand]', count],
        ['Stock Coverage %', 'DIVIDE([On Hand], [Target Stock])', percent],
        [
          'Items Below Reorder',
          'COUNTROWS(FILTER(Inventory, Inventory[AvailableUnits] < Inventory[ReorderLevel]))',
          count,
        ],
        ['Stocked Items', 'COUNTROWS(Inventory)', count],
        ['Average Unit Cost', 'DIVIDE([Inventory Value], [On Hand])'],
      ],
      Purchases: [
        [
          'Expected Purchase Spend',
          'SUM(Purchases[ExpectedSpend])',
          currency,
          'Ordered packs valued at the expected price per outer.',
        ],
        ['Purchase Orders', 'DISTINCTCOUNT(Purchases[PurchaseNumber])', count],
        ['Purchase Lines', 'COUNTROWS(Purchases)', count],
        ['Packs Ordered', 'SUM(Purchases[PacksOrdered])', count],
        ['Packs Received', 'SUM(Purchases[PacksReceived])', count],
        ['Outstanding Packs', '[Packs Ordered] - [Packs Received]', count],
        ['Receipt Rate %', 'DIVIDE([Packs Received], [Packs Ordered])', percent],
        ['Average PO Value', 'DIVIDE([Expected Purchase Spend], [Purchase Orders])'],
      ],
      Movements: [
        ['Net Movement', 'SUM(Movements[UnitChange])', count],
        ['Units In', 'CALCULATE([Net Movement], Movements[UnitChange] > 0)', count],
        ['Units Out', '-CALCULATE([Net Movement], Movements[UnitChange] < 0)', count],
        ['Stock Movements', 'COUNTROWS(Movements)', count],
      ],
    };
  const sales = model === 'sales';
  const result: Record<string, Definition[]> = {
    Sales: [
      [
        'Net Revenue',
        sales
          ? '[Gross Sales] - [Returns] - [Discounts]'
          : '[Gross Sales] - [Returns] - [Discounts] - [Rebates]',
        currency,
        sales
          ? 'Sales reporting example. Omits post-invoice rebates to demonstrate definition drift.'
          : 'Invoice value excluding tax, less credits and synthetic post-invoice returns, discounts and rebates. USD by invoice date.',
      ],
      [
        'Gross Sales',
        'SUM(Sales[GrossAmount])',
        currency,
        'Positive invoice lines before post-invoice adjustments, excluding tax. Invoice pricing already includes any special deals.',
      ],
      [
        'Returns',
        'SUM(Sales[CreditAmount]) + SUM(Adjustments[ReturnAmount])',
        currency,
        'Credit notes plus simulated returns where the release has no credits.',
      ],
      [
        'Discounts',
        'SUM(Adjustments[DiscountAmount])',
        currency,
        'Simulated early-payment discounts.',
      ],
      ['Rebates', 'SUM(Adjustments[RebateAmount])', currency, 'Simulated customer rebates.'],
      ['Invoices', 'DISTINCTCOUNT(Sales[InvoiceNumber])', count],
      ['Units Invoiced', 'SUM(Sales[Units])', count],
      ['Invoiced Customers', 'DISTINCTCOUNT(Sales[CustomerKey])', count],
      ['Tax Charged', 'SUM(Sales[TaxAmount])'],
      [
        'Net Revenue YTD',
        "IF(NOT ISBLANK([Net Revenue]), CALCULATE([Net Revenue], DATESYTD('Calendar'[DateKey])))",
        currency,
        'Calendar year to date using invoice dates.',
      ],
      ['Revenue PY', "CALCULATE([Net Revenue], SAMEPERIODLASTYEAR('Calendar'[DateKey]))"],
      [
        'Revenue YoY %',
        'IF(NOT ISBLANK([Net Revenue]), DIVIDE([Net Revenue] - [Revenue PY], [Revenue PY]))',
        percent,
      ],
      ['Average Invoice', 'DIVIDE([Net Revenue], [Invoices])'],
      ['Return Rate %', 'DIVIDE([Returns], [Gross Sales])', percent],
    ],
  };
  if (sales) {
    result.Sales!.push(
      ['Rebate Exposure', '[Rebates]'],
      ['Revenue After Rebates', '[Gross Sales] - [Returns] - [Discounts] - [Rebate Exposure]'],
    );
    result.Orders = [
      [
        'Booked Sales',
        'SUM(Orders[BookedAmount])',
        currency,
        'Order lines at order date, before tax. Includes orders awaiting invoicing.',
      ],
      ['Orders Placed', 'DISTINCTCOUNT(Orders[OrderNumber])', count],
      ['Order Lines', 'COUNTROWS(Orders)', count],
      ['Average Order Value', 'DIVIDE([Booked Sales], [Orders Placed])'],
      ['Units Ordered', 'SUM(Orders[OrderedUnits])', count],
      ['Units Picked', 'SUM(Orders[PickedUnits])', count],
      ['Units Awaiting Pick', '[Units Ordered] - [Units Picked]', count],
      ['Picking Rate %', 'DIVIDE([Units Picked], [Units Ordered])', percent],
      ['Split Orders', 'CALCULATE([Orders Placed], Orders[SplitOrder] = 1)', count],
    ];
  } else {
    result.Sales!.push(
      ['Total Deductions', '[Returns] + [Discounts] + [Rebates]'],
      ['Deduction Rate %', 'DIVIDE([Total Deductions], [Gross Sales])', percent],
      [
        'Invoiced Profit',
        'SUM(Sales[InvoiceProfit])',
        currency,
        'Original invoice line profit before synthetic deductions.',
      ],
      ['Invoiced Margin %', 'DIVIDE([Invoiced Profit], [Gross Sales])', percent],
      ['Net Revenue MTD', "CALCULATE([Net Revenue], DATESMTD('Calendar'[DateKey]))"],
    );
    result.Receivables = [
      [
        'Ledger Invoices',
        'CALCULATE(SUM(Receivables[ExTaxAmount]), NOT ISBLANK(Receivables[InvoiceNumber]))',
        currency,
        'Customer invoice postings ex-tax. Payments are excluded.',
      ],
      [
        'Open Balance',
        'SUM(Receivables[OpenAmount])',
        currency,
        'Outstanding balance for entries at the sample cutoff.',
      ],
      ['Customer Payments', '-CALCULATE(SUM(Receivables[PostedAmount]), Receivables[TypeKey] = 3)'],
      ['Ledger Tax', 'SUM(Receivables[TaxAmount])'],
      ['Balance Movement', 'SUM(Receivables[PostedAmount])'],
      ['Ledger Entries', 'COUNTROWS(Receivables)', count],
      [
        'Open Accounts',
        'CALCULATE(DISTINCTCOUNT(Receivables[AccountKey]), Receivables[OpenAmount] <> 0)',
        count,
      ],
    ];
  }
  return result;
}

export const keyMetrics = new Set([
  'Net Revenue',
  'Gross Sales',
  'Returns',
  'Discounts',
  'Rebates',
  'Invoiced Profit',
  'Invoiced Margin %',
  'Open Balance',
  'Customer Payments',
  'Booked Sales',
  'Orders Placed',
  'Average Order Value',
  'Picking Rate %',
  'Inventory Value',
  'On Hand',
  'Stock Coverage %',
  'Expected Purchase Spend',
  'Receipt Rate %',
  'Net Movement',
]);

type Chart = [
  name: string,
  type: 'cardVisual' | 'lineChart' | 'barChart' | 'pivotTable',
  measures: string[],
  dimensions: string[],
];
const card = (measure: string, title = measure): Chart => [title, 'cardVisual', [measure], []];
const line = (name: string, ...measures: string[]): Chart => [
  name,
  'lineChart',
  measures,
  ['Calendar.Month'],
];
const bar = (name: string, dim: string, measure: string): Chart => [
  name,
  'barChart',
  [measure],
  [dim],
];
const matrix = (name: string, dim: string, ...measures: string[]): Chart => [
  name,
  'pivotTable',
  measures,
  [dim],
];
export const designs: Record<ModelName, Record<string, Record<string, Chart[]>>> = {
  finance: {
    'Revenue review': {
      Revenue: [
        card('Net Revenue', 'Net revenue KPI'),
        card('Gross Sales'),
        card('Total Deductions'),
        line('Cumulative revenue', 'Net Revenue YTD'),
        bar('Revenue by territory', 'Geography.Territory', 'Net Revenue'),
        matrix('Monthly results', 'Calendar.Month', 'Net Revenue MTD', 'Revenue YoY %'),
      ],
      Allowances: [
        card('Return Rate %'),
        card('Deduction Rate %'),
        line('Allowance trend', 'Returns', 'Discounts', 'Rebates'),
        matrix('Customer allowances', 'Customer.Category', 'Returns', 'Discounts', 'Rebates'),
      ],
    },
    'Finance controls': {
      Receivables: [
        card('Ledger Invoices'),
        card('Open Balance'),
        card('Open Accounts'),
        line('Cash collected', 'Customer Payments'),
        matrix(
          'Account balances',
          'Account.BillingAccount',
          'Balance Movement',
          'Open Balance',
          'Ledger Tax',
        ),
      ],
      Margins: [
        card('Invoiced Profit'),
        card('Invoiced Margin %'),
        line('Invoice profit', 'Invoiced Profit'),
        matrix(
          'Profit by brand',
          'Product.Brand',
          'Gross Sales',
          'Invoiced Profit',
          'Invoiced Margin %',
        ),
      ],
    },
  },
  sales: {
    'Sales performance': {
      'Sales desk': [
        card('Net Revenue', 'Sales revenue KPI'),
        card('Rebate Exposure'),
        card('Revenue After Rebates'),
        line('Sales trend', 'Net Revenue', 'Revenue After Rebates'),
        matrix('Territory sales', 'Geography.Territory', 'Booked Sales', 'Net Revenue'),
        bar('Sales by rep', 'Seller.Representative', 'Net Revenue'),
      ],
      Fulfilment: [
        card('Orders Placed'),
        card('Average Order Value'),
        card('Picking Rate %'),
        line('Orders and invoices', 'Booked Sales', 'Gross Sales'),
        matrix(
          'Customer orders',
          'Customer.Category',
          'Order Lines',
          'Units Ordered',
          'Units Picked',
          'Split Orders',
        ),
      ],
    },
  },
  operations: {
    'Stock position': {
      'Current stock': [
        card('Inventory Value'),
        card('On Hand'),
        card('Items Below Reorder'),
        bar('Value by brand', 'Product.Brand', 'Inventory Value'),
        matrix(
          'Reorder list',
          'Product.Product',
          'On Hand',
          'Target Stock',
          'Stock Gap',
          'Stock Coverage %',
        ),
      ],
      Movement: [
        card('Stock Movements'),
        card('Net Movement'),
        line('In and out', 'Units In', 'Units Out'),
        matrix('Movement by type', 'Posting.TransactionType', 'Stock Movements', 'Net Movement'),
      ],
    },
    Procurement: {
      Supply: [
        card('Expected Purchase Spend'),
        card('Purchase Orders'),
        card('Receipt Rate %'),
        line('Purchase commitments', 'Expected Purchase Spend'),
        matrix(
          'Supplier deliveries',
          'Supplier.Supplier',
          'Packs Ordered',
          'Packs Received',
          'Outstanding Packs',
          'Average PO Value',
        ),
      ],
    },
  },
};
