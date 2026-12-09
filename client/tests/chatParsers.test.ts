import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseChatChartSpec } from '../src/utils/chatChart.ts';
import { parseInlineMarkdown, parseMarkdownBlocks } from '../src/utils/chatMarkdown.ts';

describe('parseChatChartSpec', () => {
  it('parses single-series donut/pie and bar specs', () => {
    const donut = parseChatChartSpec(
      JSON.stringify({
        type: 'donut',
        title: 'Asset Allocation',
        valueType: 'currency',
        data: [
          { label: 'Stocks', value: 120000 },
          { label: 'Mutual Funds', value: 85000 },
        ],
      })
    );

    assert.ok(donut);
    assert.equal(donut.type, 'donut');
    assert.equal(donut.valueType, 'currency');
    assert.deepEqual(donut.categories, ['Stocks', 'Mutual Funds']);
    assert.deepEqual(donut.series[0].data, [120000, 85000]);
  });

  it('parses multi-series bar specs and Chart.js fallback payloads', () => {
    const multi = parseChatChartSpec(
      JSON.stringify({
        type: 'bar',
        title: 'Invested vs Current',
        valueType: 'currency',
        categories: ['Personal', 'Dad'],
        series: [
          { name: 'Invested', data: [100000, 50000] },
          { name: 'Current', data: [125000, 58000] },
        ],
      })
    );

    assert.ok(multi);
    assert.equal(multi.type, 'bar');
    assert.equal(multi.series.length, 2);
    assert.deepEqual(multi.series[1].data, [125000, 58000]);

    const chartJs = parseChatChartSpec(
      JSON.stringify({
        type: 'doughnut',
        data: {
          labels: ['Equity', 'Debt'],
          datasets: [{ label: 'Share', data: [70, 30] }],
        },
      })
    );
    assert.ok(chartJs);
    assert.equal(chartJs.type, 'donut');
    assert.deepEqual(chartJs.categories, ['Equity', 'Debt']);
  });

  it('downgrades pie/donut with negative values to horizontal_bar', () => {
    const res = parseChatChartSpec(
      JSON.stringify({
        type: 'pie',
        valueType: 'percent',
        data: [
          { label: 'INFY', value: 14.5 },
          { label: 'HDFCBANK', value: -4.2 },
        ],
      })
    );

    assert.ok(res);
    assert.equal(res.type, 'horizontal_bar');
  });

  it('returns null for invalid or non-chart JSON', () => {
    assert.equal(parseChatChartSpec('{"foo": "bar"}'), null);
    assert.equal(parseChatChartSpec('not json'), null);
    assert.equal(parseChatChartSpec('{"type": "pie", "data": []}'), null);
  });
});

describe('parseMarkdownBlocks & parseInlineMarkdown', () => {
  it('parses headings, lists, tables, code blocks, and embedded chart blocks', () => {
    const md = [
      '### Portfolio Snapshot',
      '',
      'Your portfolio is up **+14.2%** overall.',
      '',
      '- Top holding: `PPFAS` (**₹1.20L**)',
      '- Weakest holding: `HDFCBANK` (-3.1%)',
      '',
      '| Holding | Value | Return |',
      '| :--- | ---: | ---: |',
      '| RELIANCE | ₹50,000 | +18.0% |',
      '| INFY | ₹32,000 | +9.5% |',
      '',
      '```chart',
      '{"type":"horizontal_bar","title":"Top Holdings","valueType":"currency","data":[{"label":"RELIANCE","value":50000},{"label":"INFY","value":32000}]}',
      '```',
    ].join('\n');

    const blocks = parseMarkdownBlocks(md);
    assert.equal(blocks.length, 5);
    assert.equal(blocks[0].type, 'heading');
    assert.equal(blocks[1].type, 'paragraph');
    assert.equal(blocks[2].type, 'list');
    assert.equal(blocks[3].type, 'table');
    assert.equal(blocks[4].type, 'chart');

    if (blocks[3].type === 'table') {
      assert.deepEqual(blocks[3].alignments, ['left', 'right', 'right']);
      assert.equal(blocks[3].rows.length, 2);
    }
    if (blocks[4].type === 'chart') {
      assert.equal(blocks[4].chart.type, 'horizontal_bar');
      assert.equal(blocks[4].chart.title, 'Top Holdings');
    }
  });

  it('preserves underscores inside identifiers while parsing inline formatting and safe links', () => {
    const tokens = parseInlineMarkdown(
      'Check `MUTUAL_FUND` and **bold** plus _italic_ and [Zerodha](https://kite.trade) and [bad](javascript:alert(1))'
    );
    const code = tokens.find((t) => t.type === 'code');
    assert.ok(code && code.type === 'code' && code.value === 'MUTUAL_FUND');
    const links = tokens.filter((t) => t.type === 'link');
    assert.equal(links.length, 1);
    assert.equal(links[0].type === 'link' ? links[0].href : '', 'https://kite.trade');
  });
});
