'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createLayout } = require('../src/keyboard/layout');

test('the layout of this PC maps letters to scan codes and back', { skip: process.platform !== 'win32' }, () => {
  const layout = createLayout();
  for (const char of ['A', 'Q', 'M', '1']) {
    assert.equal(layout.charOf(layout.scanCodeOf(char)), char);
  }
  assert.equal(layout.charOf(0x47), null); // Num7 is not a letter or digit key
});
