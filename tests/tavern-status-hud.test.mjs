import test from 'node:test';
import assert from 'node:assert/strict';
import { formatTavernStatus } from '../game/tavern-status-hud.mjs';

test('formats the Gregorian day and weekday using the current floor date', () => {
  const info = formatTavernStatus({
    全局: { 日期: '2010-08-05', 时间: '14:45', 路线: '共通' },
    玩家: { 当前位置: '一楼显像管工房门口', 资金: 680 },
  });
  assert.deepEqual(info, {
    date: { display: '8.5', weekday: 'THU', iso: '2010-08-05', label: '2010年8月5日，星期四' },
    clock: '14:45', route: '共通', location: '一楼显像管工房门口', funds: '680 円',
  });
  assert.equal(formatTavernStatus({ 全局: { 日期: '2024年2月29日' } }).date.weekday, 'THU');
});

test('keeps freeform dates and zero funds and leaves absent fields blank', () => {
  assert.deepEqual(formatTavernStatus({ 全局: { 日期: '2010-02-29', 路线: '  ' }, 玩家: { 资金: 0 } }), {
    date: { display: '2010-02-29', label: '2010-02-29' },
    clock: '', route: '', location: '', funds: '0 円',
  });
  assert.deepEqual(formatTavernStatus(undefined), { date: null, clock: '', route: '', location: '', funds: '' });
});
