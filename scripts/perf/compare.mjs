/**
 * Performance Regression Comparator
 * 
 * Compares a new performance run against the recorded baseline in scripts/perf/baseline.json.
 * Flags any metric regression over 10 percent.
 * 
 * Usage:
 *   node scripts/perf/compare.mjs [path-to-new-run.json]
 */

import fs from 'fs';
import path from 'path';

const BASELINE_PATH = path.resolve('./scripts/perf/baseline.json');

function loadJson(filePath) {
  if (!fs.existsSync(filePath)) {
    throw new Error(`File not found: ${filePath}`);
  }
  return JSON.parse(fs.readFileSync(filePath, 'utf-8'));
}

export function compareRuns(baseline, candidate, thresholdPercent = 10) {
  const comparisons = [];
  let regressionCount = 0;

  function evaluate(category, metricName, baseVal, candVal, higherIsBetter = false) {
    if (typeof baseVal !== 'number' || typeof candVal !== 'number') return;
    if (baseVal === 0 && candVal === 0) {
      comparisons.push({ category, metricName, baseVal, candVal, diffPct: 0, status: 'PASS' });
      return;
    }

    const diffPct = baseVal === 0 ? (candVal > 0 ? 100 : 0) : ((candVal - baseVal) / baseVal) * 100;
    let isRegression = false;
    let isImprovement = false;

    if (higherIsBetter) {
      if (diffPct < -thresholdPercent) isRegression = true;
      else if (diffPct > thresholdPercent) isImprovement = true;
    } else {
      if (diffPct > thresholdPercent) isRegression = true;
      else if (diffPct < -thresholdPercent) isImprovement = true;
    }

    let status = 'PASS';
    if (isRegression) {
      status = 'REGRESSION';
      regressionCount++;
    } else if (isImprovement) {
      status = 'IMPROVEMENT';
    }

    comparisons.push({
      category,
      metricName,
      baseVal: Number(baseVal.toFixed(2)),
      candVal: Number(candVal.toFixed(2)),
      diffPct: Number(diffPct.toFixed(1)),
      status,
    });
  }

  // Compare matrices
  const conditions = Object.keys(baseline.matrix || {});
  for (const cond of conditions) {
    const baseM = baseline.matrix[cond];
    const candM = candidate.matrix?.[cond];
    if (!candM) continue;

    const label = `Deck ${baseM.cardCount} (${baseM.cpuThrottle} CPU)`;

    // Time to first card
    evaluate(label, 'Time to First Card (ms)', baseM.timeToFirstCardMs, candM.timeToFirstCardMs);

    // DOM nodes & listeners
    evaluate(label, 'DOM Node Count', baseM.domNodeCount, candM.domNodeCount);
    evaluate(label, 'Active Listeners', baseM.listenerCount, candM.listenerCount);

    // Latency
    evaluate(label, 'INP Latency Overall p50 (ms)', baseM.inpLatency.overall.p50, candM.inpLatency.overall.p50);
    evaluate(label, 'INP Latency Overall p95 (ms)', baseM.inpLatency.overall.p95, candM.inpLatency.overall.p95);
    evaluate(label, 'INP Keyboard Tap p50 (ms)', baseM.inpLatency.keyboardTap.p50, candM.inpLatency.keyboardTap.p50);
    evaluate(label, 'INP Keyboard Tap p95 (ms)', baseM.inpLatency.keyboardTap.p95, candM.inpLatency.keyboardTap.p95);
    evaluate(label, 'INP Mouse Drag p50 (ms)', baseM.inpLatency.mouseDrag.p50, candM.inpLatency.mouseDrag.p50);
    evaluate(label, 'INP Touch Emulation p50 (ms)', baseM.inpLatency.touchEmulation.p50, candM.inpLatency.touchEmulation.p50);

    // Frame times & dropped frames
    evaluate(label, 'Dropped Frame Rate (%)', baseM.frameTimes.droppedFramePct, candM.frameTimes.droppedFramePct);
    evaluate(label, 'Wheel Frame Time p95 (ms)', baseM.frameTimes.distribution.p95, candM.frameTimes.distribution.p95);
    evaluate(label, 'Max Frame Time (ms)', baseM.frameTimes.distribution.max, candM.frameTimes.distribution.max);

    // Long tasks
    evaluate(label, 'Long Tasks Count (>50ms)', baseM.longTasks.count, candM.longTasks.count);
    evaluate(label, 'Total Blocking Time (ms)', baseM.longTasks.totalBlockingTimeMs, candM.longTasks.totalBlockingTimeMs);
  }

  // Compare Soak if both have it
  if (baseline.soak && candidate.soak) {
    const sBase = baseline.soak;
    const sCand = candidate.soak;
    evaluate('Soak Test (10k cards)', 'Net Heap Delta (MB)', sBase.netHeapDeltaMb, sCand.netHeapDeltaMb);
    evaluate('Soak Test (10k cards)', 'Net DOM Node Delta', sBase.netDomDelta, sCand.netDomDelta);
    evaluate('Soak Test (10k cards)', 'Duration (ms)', sBase.durationMs, sCand.durationMs);
  }

  return {
    comparisons,
    regressionCount,
    passed: regressionCount === 0,
  };
}

function printComparisonTable(results) {
  console.log('\n========================================================================================');
  console.log('📊 PERFORMANCE COMPARISON AGAINST BASELINE (Threshold: > 10% regression)');
  console.log('========================================================================================');
  console.log(
    `${'Category'.padEnd(28)} | ${'Metric'.padEnd(30)} | ${'Baseline'.padEnd(10)} | ${'Candidate'.padEnd(10)} | ${'Diff %'.padEnd(9)} | Status`
  );
  console.log('----------------------------------------------------------------------------------------');

  for (const c of results.comparisons) {
    const statusIcon =
      c.status === 'REGRESSION' ? '❌ REGRESSION' : c.status === 'IMPROVEMENT' ? '⚡ FASTER' : '✓ PASS';
    const diffStr = (c.diffPct > 0 ? `+${c.diffPct}%` : `${c.diffPct}%`).padEnd(9);
    console.log(
      `${c.category.padEnd(28)} | ${c.metricName.padEnd(30)} | ${String(c.baseVal).padEnd(10)} | ${String(c.candVal).padEnd(10)} | ${diffStr} | ${statusIcon}`
    );
  }

  console.log('========================================================================================');
  if (results.passed) {
    console.log(`🎉 ALL CHECKS PASSED: Zero regressions > 10% detected against baseline.\n`);
  } else {
    console.error(`❌ REGRESSION DETECTED: Found ${results.regressionCount} metrics regressing by > 10%!\n`);
  }
}

// CLI Execution
if (process.argv[1] && process.argv[1].endsWith('compare.mjs')) {
  try {
    const candidateArg = process.argv[2] || BASELINE_PATH;
    console.log(`🔍 Loading Baseline: ${BASELINE_PATH}`);
    console.log(`🔍 Loading Candidate: ${candidateArg}`);

    const baselineData = loadJson(BASELINE_PATH);
    const candidateData = loadJson(candidateArg);

    const report = compareRuns(baselineData, candidateData, 10);
    printComparisonTable(report);

    process.exit(report.passed ? 0 : 1);
  } catch (err) {
    console.error('❌ Error executing comparison:', err.message);
    process.exit(1);
  }
}
