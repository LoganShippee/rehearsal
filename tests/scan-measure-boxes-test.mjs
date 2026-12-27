import { printedMeasureBoxes } from '../tools/browser-scan/page-facts.js';

const staff = (system, y, bars) => ({ system, x: 0.1, w: 0.8, y, h: 0.04, bars });
const lines = [{ measure: 0, top: 0.12 }, { measure: 3, top: 0.52 }];
const firstSystem = [
  staff(0, 0.12, [0.35, 0.61, 0.9]),
  staff(0, 0.20, [0.35, 0.48, 0.61, 0.615, 0.9])
];
const secondSystem = [staff(1, 0.52, [0.5, 0.9])];
const read = staffs => printedMeasureBoxes(lines, staffs, 5, 1.3);
function check(actual, expected, label) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error(label + ': ' + JSON.stringify(actual));
}
const boxes = read([...secondSystem, ...firstSystem]);
check(boxes.map(({ measureIndex }) => measureIndex), [0, 1, 2, 3, 4], 'Page-local bar order');
check(boxes.map(({ x, w }) => [x, w]), [[0.1, 0.25], [0.35, 0.26], [0.61, 0.29], [0.1, 0.4], [0.5, 0.4]],
  'Adjacent outlines share printed edges, with double bars grouped and isolated false lines ignored');
check(boxes.map(({ y, h }) => [y, h]), [[0.12, 0.12], [0.12, 0.12], [0.12, 0.12], [0.52, 0.04], [0.52, 0.04]],
  'Outlines span the staves in their own system');
check(read([staff(0, 0.12, [0.23, 0.35, 0.61, 0.9]), ...secondSystem]).map(box => box.measureIndex), [3, 4],
  'Ambiguous extra line suppresses only its own system');
check(read([staff(0, 0.12, [0.35, 0.9]), ...secondSystem]).map(box => box.measureIndex), [3, 4],
  'Missing line does not shift the later system');
check(printedMeasureBoxes(lines.slice(0, 1), firstSystem, 1, 1.3), [],
  'A single recognized bar cannot cover multiple printed bars');
print('scan-measure-boxes-test: 6 passed, 0 failed');
