"""Validate the portable artifact independently of the database used to build it."""

from collections import defaultdict
from csv import DictReader
from decimal import Decimal
from hashlib import sha256
from io import TextIOWrapper
from itertools import combinations
import json
from pathlib import Path
import unittest
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[2]
PACKAGE = ROOT / 'artifacts/wwi/MetricGraph-WWI-PowerBI.zip'


def rows(project, table):
    with TextIOWrapper(project.open('data/' + table + '.csv'), encoding='utf-8', newline='') as source:
        yield from DictReader(source)


def cents(value):
    scaled = Decimal(value) * 100
    if scaled != int(scaled):
        raise ValueError(f'Fractional cents in the export: {value}')
    return int(scaled)


@unittest.skipUnless(PACKAGE.exists(), 'Run npm run wwi:build to verify the exported projects')
class PortableProjectTests(unittest.TestCase):
    def test_only_manifest_files_and_current_csv_partitions(self):
        with ZipFile(PACKAGE) as project:
            manifest = json.loads(project.read('powerbi-manifest.json'))
            paths = [item['path'] for item in manifest['files']]
            self.assertCountEqual(paths + ['powerbi-manifest.json'], project.namelist())
            self.assertEqual(len([p for p in paths if p.endswith('.pbip')]), 5)
            self.assertEqual(len([p for p in paths if p.endswith('.csv')]), 15)
            for item in manifest['files']:
                self.assertEqual(sha256(project.read(item['path'])).hexdigest(), item['sha256'], item['path'])

    def test_visuals_fit_their_pages_without_overlap(self):
        with ZipFile(PACKAGE) as project:
            pages = defaultdict(list)
            for path in project.namelist():
                if path.endswith('/visual.json'):
                    page = path.split('/visuals/')[0]
                    pages[page].append(json.loads(project.read(path))['position'])
            self.assertEqual(sum(map(len, pages.values())), 44)
            for page, boxes in pages.items():
                layout = json.loads(project.read(page + '/page.json'))
                for box in boxes:
                    self.assertGreaterEqual(min(box['x'], box['y']), 0, page)
                    self.assertLessEqual(box['x'] + box['width'], layout['width'], page)
                    self.assertLessEqual(box['y'] + box['height'], layout['height'], page)
                for a, b in combinations(boxes, 2):
                    self.assertTrue(a['x'] + a['width'] <= b['x'] or b['x'] + b['width'] <= a['x']
                                    or a['y'] + a['height'] <= b['y'] or b['y'] + b['height'] <= a['y'], page)

    def test_reconstruct_every_region_and_month_from_the_packaged_partitions(self):
        totals = defaultdict(lambda: [0] * 7)
        with ZipFile(PACKAGE) as project:
            territory = {r['CityKey']: r['Territory'] for r in rows(project, 'Geography')}
            buyer = {r['CustomerKey']: territory[r['CityKey']] for r in rows(project, 'Customer')}
            for table in ('Sales', 'Adjustments'):
                for row in rows(project, table):
                    values = totals[(row['DateKey'][:7], buyer[row['CustomerKey']])]
                    if table == 'Sales':
                        values[0] += cents(row['GrossAmount'])
                        values[1] += cents(row['CreditAmount'])
                        values[6] += cents(row['TaxAmount'])
                    else:
                        values[1] += cents(row['ReturnAmount'])
                        values[2] += cents(row['DiscountAmount'])
                        values[3] += cents(row['RebateAmount'])
        for values in totals.values():
            values[4] = values[0] - values[1] - values[2]
            values[5] = values[4] - values[3]
        snapshot = json.loads((ROOT / 'packages/test-fixtures/src/wwi/snapshot.json').read_text())
        self.assertEqual(totals, {tuple(row[:2]): row[4:] for row in snapshot['data']['rows']})
