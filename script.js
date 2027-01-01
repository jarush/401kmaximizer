// IRS limits to sanity check the user's inputs
const IrsLimitsByYear = {
  2024: {
    baseElective: 23000,
    catchUp: 7500,
    enhancedCatchUp: 7500,
    totalContribution: 69000
  },
  2025: {
    baseElective: 23500,
    catchUp: 7500,
    enhancedCatchUp: 11250,
    totalContribution: 70000
  },
  2026: {
    baseElective: 24500,
    catchUp: 8000,
    enhancedCatchUp: 11250,
    totalContribution: 72000
  },
  2027: {
    baseElective: 25500,
    catchUp: 8500,
    enhancedCatchUp: 11750,
    totalContribution: 75000
  }
};

let chartInstance = null;

$(document).ready(() => {
  chartInstance = initChart();

  // Add handlers to the save/load buttons
  $('#save-input').on('click', exportJson);
  $('#load-input').on('change', importJson);

  // Add handler to show/hide catch-up fields
  $('#ageBracket').change(function() {
    updateIrsLimits();
    updateCatchUpVisibility();
  });

  // Update IRS defaults when the paycheck year or override checkbox changes
  $('#firstPaycheckDate, #overrideLimits').on('change', updateIrsLimits);

  // Prevent the form from submitting
  $('#inputs').on('submit', (e) => e.preventDefault());

  // Add a handler to automatically recalculate
  $('#inputs').on('change input', 'input, select', calculate);

  // Initialize the IRS limits
  updateIrsLimits();
  updateCatchUpVisibility();

  // Initial calculation
  calculate();
});

function calculate() {
  const inputs = parseInputs();
  if (!inputs) {
    resetResults();
    return;
  }

  const paycheckCounts = getPaycheckCounts(inputs.firstPaycheckDate, inputs.paycheckDate);
  const strategy = calculateStrategy(inputs, paycheckCounts);
  const paychecks = getPaychecks(inputs, paycheckCounts, strategy);

  renderResults(inputs, paycheckCounts, strategy, paychecks);
}

function setFieldError(selector, message) {
  const $el = $(selector);
  $el.addClass('is-invalid');
  $el.siblings('.invalid-feedback').text(message);
}

function clearFieldError(selector) {
  const $el = $(selector);
  $el.removeClass('is-invalid');
  $el.siblings('.invalid-feedback').text('');
}

function parseInputs() {
  const inputs = serializeInputs();
  let valid = true;

  if (inputs.baseElectiveDeferralLimit < 0) {
    setFieldError('#baseElectiveDeferralLimit',
        'Base deferral limit cannot be negative');
    valid = false;
  } else {
    clearFieldError('#baseElectiveDeferralLimit');
  }

  if (inputs.catchUpElectiveDeferralLimit < 0) {
    setFieldError('#catchUpElectiveDeferralLimit',
        'Catch-up limit cannot be negative');
    valid = false;
  } else if (inputs.ageBracket === 'under-50' &&
      inputs.catchUpElectiveDeferralLimit !== 0) {
    setFieldError('#catchUpElectiveDeferralLimit',
        'Catch-up limit must be $0 for Under 50 age group');
    valid = false;
  } else {
    clearFieldError('#catchUpElectiveDeferralLimit');
  }

  if (inputs.totalContributionLimit < 0) {
    setFieldError('#totalContributionLimit',
        'Total contribution limit cannot be negative');
    valid = false;
  } else {
    clearFieldError('#totalContributionLimit');
  }

  if (inputs.companyMatchPct < 0 || inputs.companyMatchPct > 100) {
    setFieldError('#companyMatchPct',
        'Company match must be between 0% and 100%');
    valid = false;
  } else {
    clearFieldError('#companyMatchPct');
  }

  if (inputs.paycheckGross < 0) {
    setFieldError('#paycheckGross',
        'Paycheck gross income cannot be negative');
    valid = false;
  } else {
    valid = inputs.paycheckGross > 0;
    clearFieldError('#paycheckGross');
  }

  if (inputs.paycheckYtdGross < 0) {
    setFieldError('#paycheckYtdGross',
        'Paycheck YTD gross income cannot be negative');
    valid = false;
  } else {
    clearFieldError('#paycheckYtdGross');
  }

  if (inputs.paycheckYtdPreTaxContrib < 0) {
    setFieldError('#paycheckYtdPreTaxContrib',
        'YTD pre-tax contributions cannot be negative');
    valid = false;
  } else {
    clearFieldError('#paycheckYtdPreTaxContrib');
  }

  if (inputs.paycheckYtdRothContrib < 0) {
    setFieldError('#paycheckYtdRothContrib',
        'YTD Roth contributions cannot be negative');
    valid = false;
  } else {
    clearFieldError('#paycheckYtdRothContrib');
  }

  if (inputs.paycheckYtdPostTaxContrib < 0) {
    setFieldError('#paycheckYtdPostTaxContrib',
        'YTD post-tax contributions cannot be negative');
    valid = false;
  } else {
    clearFieldError('#paycheckYtdPostTaxContrib');
  }

  if (inputs.futurePostTaxContribPct < 0 || inputs.futurePostTaxContribPct > 100) {
    setFieldError('#futurePostTaxContribPct',
        'Post-tax percentage must be between 0% and 100%');
    valid = false;
  } else {
    clearFieldError('#futurePostTaxContribPct');
  }

  if (inputs.firstPaycheckDate !== '') {
    try {
      inputs.firstPaycheckDate = Temporal.PlainDate.from(inputs.firstPaycheckDate);
      clearFieldError('#firstPaycheckDate');
    } catch {
      setFieldError('#firstPaycheckDate', 'Invalid first paycheck date format');
      valid = false;
    }
  } else {
    clearFieldError('#firstPaycheckDate');
    valid = false;
  }

  if (inputs.paycheckDate !== '') {
    try {
      inputs.paycheckDate = Temporal.PlainDate.from(inputs.paycheckDate);
      clearFieldError('#paycheckDate');
    } catch {
      setFieldError('#paycheckDate', 'Invalid paycheck date format');
      valid = false;
    }
  } else {
    clearFieldError('#paycheckDate');
    valid = false;
  }

  // Make sure the paycheck date doesn't come before the first paycheck date
  if (inputs.paycheckDate instanceof Temporal.PlainDate &&
      inputs.firstPaycheckDate instanceof Temporal.PlainDate) {
    if (Temporal.PlainDate.compare(inputs.paycheckDate, inputs.firstPaycheckDate) < 0) {
      setFieldError('#paycheckDate', 'Paycheck cannot come before first paycheck date');
      valid = false;
    } else {
      clearFieldError('#paycheckDate');
    }
  }

  if (!valid) {
    return null;
  }

  return inputs;
}

function getExpectedIrsLimits(year, ageBracket) {
  const irsLimits = IrsLimitsByYear[year];
  if (!irsLimits) {
    return null;
  }

  let catchUp = 0;
  if (ageBracket === '50-59' || ageBracket === '64-plus') {
    catchUp = irsLimits.catchUp;
  } else if (ageBracket === '60-63') {
    catchUp = irsLimits.enhancedCatchUp;
  }

  return {
    baseElectiveDeferralLimit: irsLimits.baseElective,
    catchUpElectiveDeferralLimit: catchUp,
    totalContributionLimit: irsLimits.totalContribution + catchUp
  };
}

function updateIrsLimits() {
  // Default to the current year
  let year = Temporal.Now.plainDateISO().year;

  // Update to the first paycheck's year if it's a valid date
  const firstPaycheckDateStr = $('#firstPaycheckDate').val();
  if (firstPaycheckDateStr) {
    try {
      year = Temporal.PlainDate.from(firstPaycheckDateStr).year;
    } catch {
    }
  }

  const ageBracket = $('#ageBracket').val() || 'under-50';

  const defaults = getExpectedIrsLimits(year, ageBracket);
  if (!defaults) {
    // Unknown year: disable override toggle and unlock limit inputs for manual entry
    $('#overrideLimits').prop({ checked: false, disabled: true });
    $('#baseElectiveDeferralLimit').prop('disabled', false);
    $('#catchUpElectiveDeferralLimit').prop('disabled', false);
    $('#totalContributionLimit').prop('disabled', false);
  } else if ($('#overrideLimits').prop('disabled', false).is(':checked')) {
    // Unlock limits if the user wants to override or we don't know the limits
    $('#baseElectiveDeferralLimit').prop('disabled', false);
    $('#catchUpElectiveDeferralLimit').prop('disabled', false);
    $('#totalContributionLimit').prop('disabled', false);
  } else {
    // Lock down limits if we're using the defaults
    $('#baseElectiveDeferralLimit').val(defaults.baseElectiveDeferralLimit).prop('disabled', true);
    $('#catchUpElectiveDeferralLimit').val(defaults.catchUpElectiveDeferralLimit).prop('disabled', true);
    $('#totalContributionLimit').val(defaults.totalContributionLimit).prop('disabled', true);
  }
}

function updateCatchUpVisibility() {
  const ageBracket = $('#ageBracket').val() || 'under-50';
  if (ageBracket === 'under-50') {
    $('.catchup').addClass('d-none');
    $('#catchUpElectiveDeferralLimit').val(0);
    $('#priorYearHighEarner').prop('checked', false);
  } else {
    $('.catchup').removeClass('d-none');
  }
}

function getPaycheckCounts(firstPaycheckDate, paycheckDate) {
  const currentYear = firstPaycheckDate.year;
  const nextYearStart = Temporal.PlainDate.from({ year: currentYear + 1, month: 1, day: 1 });

  // Calculate the current paycheck index (round to handle irregular paydays)
  const currentIndex = Math.round(firstPaycheckDate.until(paycheckDate).days / 14);

  // Calculate the total number of paychecks
  let total = Math.ceil(firstPaycheckDate.until(nextYearStart).days / 14);

  // Add an extra paycheck if the final payday lands on Jan 1 of next year
  const finalPayDate = firstPaycheckDate.add({ days: total * 14 });
  if (finalPayDate.equals(nextYearStart)) {
    total++;
  }

  // Calculate the number of remaining paychecks
  const remaining = total - (currentIndex + 1);

  return { total, remaining, currentIndex };
}

function calculateStrategy(inputs, paycheckCounts) {
  // Compute how much has been contributed and how much remains
  const totalElectiveDeferral = inputs.paycheckYtdPreTaxContrib + inputs.paycheckYtdRothContrib;
  const maxElectiveDeferralLimit = inputs.baseElectiveDeferralLimit + inputs.catchUpElectiveDeferralLimit;
  const remainingElectiveDeferral = Math.max(0, maxElectiveDeferralLimit - totalElectiveDeferral);

  // Check if it's not possible to adjust contributions to maximize deferrals
  if (paycheckCounts.remaining <= 0 || remainingElectiveDeferral <= 0) {
    return { initialPct: 0, futurePct: 0, switchPaycheckIndex: paycheckCounts.currentIndex };
  }

  // Compute the exact target percent to maximize deferrals
  const targetPct = (remainingElectiveDeferral / (paycheckCounts.remaining * inputs.paycheckGross)) * 100;
  if (targetPct > 100) {
    return { initialPct: 100, futurePct: 100, switchPaycheckIndex: paycheckCounts.total };
  }

  const initialPct = Math.ceil(targetPct);
  const futurePct = Math.floor(targetPct);

  // Compute what paycheck to switch from initial to future percent
  const switchPaycheckIndex = paycheckCounts.currentIndex + Math.ceil((targetPct - futurePct) * paycheckCounts.remaining) + 1;

  return { initialPct, futurePct, switchPaycheckIndex };
}

function getPaychecks(inputs, paycheckCounts, strategy) {
  const paychecks = [];
  let runningPreTax = 0;
  let runningRoth = 0;
  let runningCatchUp = 0;
  let runningPostTax = 0;
  let runningMatch = 0;

  const totalElectiveDeferral = inputs.paycheckYtdPreTaxContrib + inputs.paycheckYtdRothContrib;
  const ytdCatchUp = Math.max(0, totalElectiveDeferral - inputs.baseElectiveDeferralLimit);

  // Estimate YTD match
  const approximatePastMatchRate = inputs.paycheckYtdGross > 0 ? Math.min(inputs.companyMatchPct, ((inputs.paycheckYtdPreTaxContrib + inputs.paycheckYtdRothContrib) / inputs.paycheckYtdGross) * 100) : 0;
  const ytdMatch = inputs.paycheckYtdGross * (approximatePastMatchRate / 100);

  for (let i = 0; i < paycheckCounts.total; i++) {
    // Calculate the paycheck date for this paycheck
    const payDate = inputs.firstPaycheckDate.add({ days: i * 14 });
    const payDateStr = payDate.toLocaleString(undefined, { month: 'short', day: 'numeric' });

    if (i <= paycheckCounts.currentIndex) {
      // Estimate historical paychecks
      const historyWeight = (i + 1) / (paycheckCounts.currentIndex + 1);
      runningPreTax = inputs.paycheckYtdPreTaxContrib * historyWeight;
      runningRoth = inputs.paycheckYtdRothContrib * historyWeight;
      runningCatchUp = ytdCatchUp * historyWeight;
      runningPostTax = inputs.paycheckYtdPostTaxContrib * historyWeight;
      runningMatch = ytdMatch * historyWeight;
    } else {
      //  Project future paychecks
      const currentPct = (i < strategy.switchPaycheckIndex) ? strategy.initialPct : strategy.futurePct;
      const matchPct = Math.min(inputs.companyMatchPct, currentPct);
      const electiveDeferral = inputs.paycheckGross * (currentPct / 100);

      // Calculate the base pre-tax deferral
      const preTaxRoomLeft = Math.max(0, inputs.baseElectiveDeferralLimit - (runningPreTax + runningRoth - runningCatchUp));
      const preTaxDeferral = Math.min(electiveDeferral, preTaxRoomLeft);

      // Calculate the catch-up deferral (if allowed)
      let catchUpDeferral = 0;
      if (inputs.ageBracket !== 'under-50') {
        const catchUpRoomLeft = Math.max(0, inputs.catchUpElectiveDeferralLimit - runningCatchUp);
        const remainingDeferral = Math.max(0, electiveDeferral - preTaxDeferral);
        catchUpDeferral = Math.min(remainingDeferral, catchUpRoomLeft);
      }

      runningPreTax += preTaxDeferral;
      if (inputs.priorYearHighEarner) {
        runningRoth += catchUpDeferral;
      } else {
        runningPreTax += catchUpDeferral;
      }

      runningCatchUp += catchUpDeferral;
      runningPostTax += (inputs.paycheckGross * (inputs.futurePostTaxContribPct / 100));
      runningMatch += (inputs.paycheckGross * (matchPct / 100));
    }

    paychecks.push({
      payDate: payDateStr,
      preTax: runningPreTax,
      roth: runningRoth,
      postTax: runningPostTax,
      match: runningMatch,
      totalCombined: runningPreTax + runningRoth + runningPostTax + runningMatch
    });
  }

  return paychecks;
}

function resetResults() {
  $('#schedule-text').html('<strong>Awaiting Inputs:</strong> Please provide valid input parameters.');
  $('#val-paychecks-current').text('0');
  $('#val-paychecks-total').text('0');
  $('#val-new-pretax-contrib').text('$0.00');
  $('#val-new-posttax-contrib').text('$0.00');
  $('#val-projected-pretax').text('$0.00');
  $('#val-projected-roth').text('$0.00');
  $('#val-projected-posttax').text('$0.00');
  $('#val-projected-match').text('$0.00');
  $('#val-projected-total').text('$0.00');

  if (chartInstance) {
    chartInstance.data.labels = [];
    chartInstance.data.datasets.forEach(dataset => { dataset.data = []; });
    chartInstance.update();
  }
}

function renderResults(inputs, paycheckCounts, strategy, paychecks) {
  const lastPaycheck = paychecks[paychecks.length - 1];
  
  // Update Analytics Labels
  $('#val-paychecks-current').text(paycheckCounts.currentIndex + 1);
  $('#val-paychecks-total').text(paycheckCounts.total);
  $('#val-new-pretax-contrib').text('$' + (inputs.paycheckGross * (strategy.initialPct / 100)).toLocaleString(undefined, { maximumFractionDigits: 2 }));
  $('#val-new-posttax-contrib').text('$' + (inputs.paycheckGross * (inputs.futurePostTaxContribPct / 100)).toLocaleString(undefined, { maximumFractionDigits: 2 }));
  $('#val-projected-pretax').text('$' + lastPaycheck.preTax.toLocaleString(undefined, { maximumFractionDigits: 2 }));
  $('#val-projected-roth').text('$' + lastPaycheck.roth.toLocaleString(undefined, { maximumFractionDigits: 2 }));
  $('#val-projected-posttax').text('$' + lastPaycheck.postTax.toLocaleString(undefined, { maximumFractionDigits: 2 }));
  $('#val-projected-match').text('$' + lastPaycheck.match.toLocaleString(undefined, { maximumFractionDigits: 2 }));
  $('#val-projected-total').text('$' + lastPaycheck.totalCombined.toLocaleString(undefined, { maximumFractionDigits: 2 }));

  // Create the schedule bullet list
  const $ul = $('<ul>');
  if (paycheckCounts.remaining === 0) {
    $ul.append($('<li>').html('<strong>No More Paychecks:</strong> There are no more paychecks remaining to try and maximize contributions.'));
  } else if (strategy.initialPct === 0) {
    $ul.append($('<li>').html('<strong>Fully Funded:</strong> Elective deferral limit already reached.'));
  } else if (strategy.initialPct === 100) {
    $ul.append($('<li>').html('<strong>Short-fall:</strong> You will likely not maximize your contributions even if you set your rate to <strong>100%</strong>.'));
  } else {
    // Start with what should be done today
    $ul.append($('<li>').html(`Set rate to <strong>${strategy.initialPct}%</strong> before the next paycheck.`));

    // Add when contributions need to be updated (if needed)
    if (strategy.switchPaycheckIndex < (paycheckCounts.total - 1) &&
        strategy.futurePct >= 0) {
      // Calculate the target paycheck date to switch contributions
      const targetPaycheckDate = inputs.firstPaycheckDate.add({ days: strategy.switchPaycheckIndex * 14 });
      const targetPaycheckDateStr = targetPaycheckDate.toLocaleString(undefined, { month: 'short', day: 'numeric' });

      // Step back 13 days to find the adjustment reminder date
      const adjustDate = targetPaycheckDate.subtract({ days: 13 });
      const adjustDateStr = adjustDate.toLocaleString(undefined, { month: 'short', day: 'numeric' });

      $ul.append($('<li>').html(`On <strong>${adjustDateStr}</strong> change your rate to <strong>${strategy.futurePct}%</strong> so it processes in time for your <strong>${targetPaycheckDateStr}</strong> paycheck.`));
    } else {
      $ul.append($('<li>').html('No further changes are needed for the rest of this year.'));
    }
  }

  // Check if any company match will be lost
  if (strategy.initialPct < inputs.companyMatchPct ||
      strategy.futurePct < inputs.companyMatchPct) {
    $ul.append($('<li>')
      .addClass('text-danger')
      .text('Warning: Contribution rate falls below company match rate. You will lose some company match money.'));
  }

  // Check if projected contributions are over the total contribution limit
  if (lastPaycheck.totalCombined > inputs.totalContributionLimit) {
    $ul.append($('<li>')
      .addClass('text-danger')
      .text(`Warning: Total projected contributions ($${lastPaycheck.totalCombined.toLocaleString(undefined, {maximumFractionDigits:0})}) exceed the IRS Combined Annual Limit.`));
  }

  // Add a warning if the limits seem fishy
  const selectedYear = inputs.firstPaycheckDate.year;
  const irsLimits = getExpectedIrsLimits(selectedYear, inputs.ageBracket);
  if (irsLimits) {
    if (inputs.baseElectiveDeferralLimit !== irsLimits.baseElectiveDeferralLimit) {
      $ul.append($('<li>')
        .addClass('text-danger')
        .text(`Warning: Base elective limit $${inputs.baseElectiveDeferralLimit.toLocaleString()} differs from ${selectedYear} IRS defaults ($${irsLimits.baseElectiveDeferralLimit.toLocaleString()}).`));
    }
    if (inputs.ageBracket !== 'under-50' && inputs.catchUpElectiveDeferralLimit !== irsLimits.catchUpElectiveDeferralLimit) {
      $ul.append($('<li>')
        .addClass('text-danger')
        .text(`Warning: Catch-up elective limit $${inputs.catchUpElectiveDeferralLimit.toLocaleString()} differs from ${selectedYear} IRS defaults ($${irsLimits.catchUpElectiveDeferralLimit.toLocaleString()}).`));
    }
    if (inputs.totalContributionLimit !== irsLimits.totalContributionLimit) {
      $ul.append($('<li>')
        .addClass('text-danger')
        .text(`Warning: Total contribution limit $${inputs.totalContributionLimit.toLocaleString()} differs from ${selectedYear} IRS defaults ($${irsLimits.totalContributionLimit.toLocaleString()}).`));
    }
  } else {
    const $link = $('<a>', {
      href: 'https://www.irs.gov/retirement-plans/cola-increases-for-dollar-limitations-on-benefits-and-contributions',
      target: '_blank',
      rel: 'noopener noreferrer',
      class: 'alert-link',
      text: 'Review official IRS limits'
    }).css('text-decoration', 'underline');

    // Provide a warning that we cannot verify the limits
    $ul.append($('<li>')
      .addClass('text-danger')
      .text(`Warning: Cannot verify limits. ${selectedYear} data has not been added to the dataset yet. `)
      .append($link)
      .append('.')
    );
  }

  $('#schedule-text').html($ul);

  renderChart(inputs, paycheckCounts, paychecks, strategy);
}

function initChart() {
  // Create the chart
  const ctx = $('#forecastChart')[0].getContext('2d');
  return new Chart(ctx, {
    type: 'line',
    data: {
      labels: [],
      datasets: [
        {
          label: 'Pre-Tax ($)',
          stack: "combined",
          data: [],
          borderColor: '#2b6cb0',
          backgroundColor: 'rgba(43, 108, 176, 0.1)',
          borderWidth: 3,
          fill: true,
          tension: 0.1,
          pointStyle: 'circle',
          pointBorderWidth: 2,
          pointBackgroundColor: (context) => {
            const idx = context.dataIndex;
            const options = context.chart.options;
            if (idx === options.switchIdx) {
              return '#dd6b20'; // Orange
            } else if (idx <= options.historyLimit) {
              return '#718096'; // Grey
            } else {
              return '#2b6cb0'; // Blue
            }
          },
          pointBorderColor: (context) => context.dataset.pointBackgroundColor(context)
        },
        {
          label: 'Roth ($)',
          stack: "combined",
          data: [],
          borderColor: '#805ad5',
          backgroundColor: 'rgba(128, 90, 213, 0.15)',
          borderWidth: 3,
          fill: true,
          tension: 0.1,
          pointStyle: 'circle',
          pointBorderWidth: 2,
          pointBackgroundColor: '#805ad5',
          pointBorderColor: '#805ad5'
        },
        {
          label: 'Post-Tax ($)',
          stack: "combined",
          data: [],
          borderColor: '#319795',
          backgroundColor: 'rgba(49, 151, 149, 0.2)',
          borderWidth: 3,
          fill: true,
          tension: 0.1,
          pointStyle: 'circle',
          pointBorderWidth: 2,
          pointBackgroundColor: '#319795',
          pointBorderColor: '#319795'
        },
        {
          label: 'Company Match ($)',
          stack: "combined",
          data: [],
          borderColor: '#b7791f',
          backgroundColor: 'rgba(183, 121, 31, 0.15)',
          borderWidth: 3,
          fill: true,
          tension: 0.1,
          pointStyle: 'circle',
          pointBorderWidth: 2,
          pointBackgroundColor: '#b7791f',
          pointBorderColor: '#b7791f'
        },
        {
          label: 'Base Limit',
          stack: 'baseElectiveDeferralLimit',
          stacked: false,
          data: [],
          borderColor: '#e53e3e',
          borderWidth: 1.5,
          borderDash: [5, 5],
          fill: false,
          pointBorderColor: '#e53e3e',
          pointRadius: 0,
          pointHitRadius: 0
        },
        {
          label: 'Catch-Up Limit',
          stack: 'catchUpElectiveDeferralLimit',
          stacked: false,
          data: [],
          borderColor: '#e53e3e',
          borderWidth: 1.5,
          borderDash: [5, 5],
          fill: false,
          pointBorderColor: '#e53e3e',
          pointRadius: 0,
          pointHitRadius: 0
        },
        {
          label: 'Combined Limit',
          stack: 'totalContributionLimit',
          stacked: false,
          data: [],
          borderColor: '#741b1b',
          borderWidth: 1.5,
          borderDash: [5, 5],
          fill: false,
          pointBorderColor: '#741b1b',
          pointRadius: 0,
          pointHitRadius: 0
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,

      // Custom options used by the point color func
      historyLimit: 0,
      switchIdx: 0,

      scales: {
        y: {
          stacked: true,
          beginAtZero: true,
          max: 30000,
          grid: { color: '#e2e8f0' }
        },
        x: { grid: { display: false } }
      },

      plugins: {
        legend: {
          display: true,
          position: 'top',
          labels: {
            usePointStyle: true,
            pointStyle: 'line',
            boxWidth: 30
          }
        }
      }
    }
  });
}

function renderChart(inputs, paycheckCounts, paychecks, strategy) {
  if (!chartInstance) {
    return;
  }

  // Update our state in the chart for the point color funcs
  chartInstance.options.historyLimit = paycheckCounts.currentIndex;
  chartInstance.options.switchIdx = strategy.switchPaycheckIndex;

  // Set the dataset labels to the pay dates
  chartInstance.data.labels = paychecks.map(p => p.payDate);

  // Update the paycheck datasets
  chartInstance.data.datasets[0].data = paychecks.map(p => p.preTax);
  chartInstance.data.datasets[1].data = paychecks.map(p => p.roth);
  chartInstance.data.datasets[2].data = paychecks.map(p => p.postTax);
  chartInstance.data.datasets[3].data = paychecks.map(p => p.match);

  // Update the limit lines
  const n = paychecks.length;
  chartInstance.data.datasets[4].data = Array(n).fill(inputs.baseElectiveDeferralLimit);
  chartInstance.data.datasets[5].data = Array(n).fill(inputs.baseElectiveDeferralLimit + inputs.catchUpElectiveDeferralLimit);
  chartInstance.data.datasets[6].data = Array(n).fill(inputs.totalContributionLimit);

  // Hide non-applicable datasets
  const lastPaycheck = paychecks[paychecks.length - 1];
  chartInstance.data.datasets[1].hidden = lastPaycheck.roth === 0;
  chartInstance.data.datasets[2].hidden = lastPaycheck.postTax === 0;
  chartInstance.data.datasets[5].hidden = inputs.ageBracket === 'under-50';
  chartInstance.data.datasets[6].hidden = lastPaycheck.postTax === 0;

  // Update the Y-axis max
  chartInstance.options.scales.y.max = Math.ceil(Math.max(lastPaycheck.totalCombined, inputs.totalContributionLimit));

  // Trigger the updates
  chartInstance.update();
}

function serializeInputs() {
  const data = {};

  $('#inputs').find('input, select').each(function() {
    if (!this.id) {
      return;
    }

    if (this.type === 'checkbox') {
      data[this.id] = this.checked;
    } else if (this.type === 'number') {
      data[this.id] = parseFloat(this.value) || 0;
    } else {
      data[this.id] = this.value;
    }
  });

  return data;
}

function exportJson() {
  // Serialize the input into a JSON string
  const data = serializeInputs();
  const jsonString = JSON.stringify(data, null, 2);

  // Create a blob from the JSON, and create a URL pointing to the blob
  const blob = new Blob([jsonString], { type: 'application/json' });
  const url = URL.createObjectURL(blob);

  // Generate the date stamp (YYYY-MM-DD)
  const dateStamp = Temporal.Now.plainDateISO().toString();

  // Create a link that points to the JSON blob
  const link = document.createElement('a');
  link.href = url;
  link.download = `401k-maximizer-${dateStamp}.json`;

  // Add, trigger, and remove the link
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);

  // Clean-up the URL after it's had a chance to trigger
  setTimeout(() => URL.revokeObjectURL(url), 100);
}

function importJson(e) {
  const file = e.target.files[0];
  if (!file) {
    return;
  }

  const reader = new FileReader();
  reader.onload = function(evt) {
    try {
      const data = JSON.parse(evt.target.result);

      // Populate the inputs with the data
      $('#inputs').find('input, select').each(function() {
        const id = this.id;
        if (!id || !Object.hasOwn(data, id)) {
          // Skip inputs where we don't have data that matches the id
          return;
        }

        if (this.type === 'checkbox') {
          $(this).prop('checked', data[id] === true);
        } else {
          $(this).val(data[id]);
        }
      });

      updateIrsLimits();
      updateCatchUpVisibility();
      calculate();
    } catch (err) {
      console.error('Error parsing file:', err);
      alert('Error parsing file: Invalid file structure or format.');
    } finally {
      $('#load-input').val('');
    }
  };
  reader.readAsText(file);
}

