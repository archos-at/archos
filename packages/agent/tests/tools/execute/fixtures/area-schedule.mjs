import { readFile, writeFile } from "node:fs/promises";
import Decimal from "decimal.js";
import ExcelJS from "exceljs";

export default async function () {
  const styles = JSON.parse(await readFile("/workspace/design/build/xlsx-styles.json", "utf8"));
  const rooms = [
    ["EG", "Wohnen", 32.4],
    ["EG", "Küche", 11.2],
    ["OG", "Zimmer 1", 14.85],
  ];
  const total = rooms.reduce((sum, row) => sum.plus(row[2]), new Decimal(0)).toNumber();

  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Flächen", {
    pageSetup: { paperSize: 9, orientation: "portrait", fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
  });
  sheet.columns = [
    { header: "Geschoss", key: "storey", width: 12 },
    { header: "Raum", key: "room", width: 32 },
    { header: "Fläche", key: "area", width: 16, style: { numFmt: '#,##0.00 "m²"' } },
  ];
  sheet.addRows(rooms);

  const last = rooms.length + 1;
  sheet.addRow([null, "Summe", { formula: `SUM(C2:C${last})`, result: total }]);
  const setStyle = (cell, { font, border, alignment }) => {
    cell.font = font;
    cell.border = border;
    cell.alignment = alignment;
  };
  sheet.getRow(1).eachCell((cell) => setStyle(cell, styles.header));
  for (let row = 2; row <= last; row++) {
    sheet.getRow(row).eachCell((cell, column) => setStyle(cell, column === 3 ? styles.number : styles.cell));
  }
  sheet.getRow(last + 1).eachCell((cell) => setStyle(cell, styles.total));
  sheet.autoFilter = { from: "A1", to: { row: last, column: 3 } };

  await writeFile("/workspace/Flaechenaufstellung.xlsx", new Uint8Array(await workbook.xlsx.writeBuffer()));
  return { file: "/workspace/Flaechenaufstellung.xlsx", rows: rooms.length, total };
}
