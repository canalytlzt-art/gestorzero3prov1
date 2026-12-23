import assert from 'node:assert/strict';
import { posix } from 'node:path';
import { crc32 } from 'node:zlib';
import { DOMParser, type Element } from '@xmldom/xmldom';
import AdmZip from 'adm-zip';

const main = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const officeRel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const packageRel = 'http://schemas.openxmlformats.org/package/2006/relationships';

function textRuns(element: Element): string {
  return Array.from(element.getElementsByTagNameNS(main, 't'), node => node.textContent).join('');
}

// Read the OOXML directly so the exporter and verifier never share a spreadsheet parser.
export function assertWorkbookReadableIndependently(
  bytes: Buffer,
  expectedSheetNames: string[],
): { strings: string[]; cellCount: number } {
  const archive = new AdmZip(bytes);
  for (const entry of archive.getEntries()) {
    assert.equal(crc32(entry.getData()), entry.header.crc, entry.entryName);
  }
  const parser = new DOMParser({ onError: (_, message) => assert.fail(message) });
  function xml(path: string) {
    const entry = archive.getEntry(path);
    assert.ok(entry, `Missing XLSX part: ${path}`);
    return parser.parseFromString(entry.getData().toString('utf8'), 'application/xml');
  }

  const workbook = xml('xl/workbook.xml');
  const rels = xml('xl/_rels/workbook.xml.rels');
  const targets = new Map<string, string>();
  for (const rel of Array.from(rels.getElementsByTagNameNS(packageRel, 'Relationship'))) {
    const id = rel.getAttribute('Id');
    const target = rel.getAttribute('Target');
    assert.ok(id && target);
    targets.set(id, posix.resolve('/xl', target).slice(1));
  }
  const shared = archive.getEntry('xl/sharedStrings.xml')
    ? Array.from(xml('xl/sharedStrings.xml').getElementsByTagNameNS(main, 'si'), textRuns)
    : [];

  const sheetNames: string[] = [];
  const strings: string[] = [];
  let cellCount = 0;
  for (const sheet of Array.from(workbook.getElementsByTagNameNS(main, 'sheet'))) {
    const name = sheet.getAttribute('name');
    const id = sheet.getAttributeNS(officeRel, 'id');
    assert.ok(name && id);
    sheetNames.push(name);
    const path = targets.get(id);
    assert.ok(path, `Missing relationship for ${name}`);
    const cells = xml(path).getElementsByTagNameNS(main, 'c');
    cellCount += cells.length;
    for (const cell of Array.from(cells)) {
      assert.equal(cell.getElementsByTagNameNS(main, 'f').length, 0,
        `Unexpected executable formula in ${name}!${cell.getAttribute('r')}`);
      const type = cell.getAttribute('t');
      const value = cell.getElementsByTagNameNS(main, 'v').item(0);
      if (type === 's') {
        const index = Number(value?.textContent);
        assert.ok(Number.isInteger(index) && index >= 0 && index < shared.length);
        strings.push(shared[index]!);
      } else if (type === 'inlineStr') {
        strings.push(textRuns(cell));
      } else if (type === 'str' && value) {
        strings.push(value.textContent ?? '');
      }
    }
  }
  assert.deepEqual(sheetNames, expectedSheetNames);
  assert.ok(cellCount > 0, 'the workbook must contain populated OOXML cells');
  return { strings, cellCount };
}
