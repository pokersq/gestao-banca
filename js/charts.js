/* =========================================================
   charts.js — gráficos (Chart.js)
   ========================================================= */
const Charts = (() => {
  const C = {
    accent: '#7c5cff', accent2: '#22d3ee',
    pos: '#22c55e', neg: '#f43f5e', void: '#94a3b8', warn: '#f59e0b',
    grid: 'rgba(255,255,255,0.06)', text: '#8b95ad'
  };
  const instances = {};
  const available = typeof Chart !== 'undefined';

  if (available) {
    Chart.defaults.color = C.text;
    Chart.defaults.font.family = "'Inter', system-ui, sans-serif";
    Chart.defaults.font.size = 11;
    Chart.defaults.borderColor = C.grid;
    Chart.defaults.plugins.legend.labels.boxWidth = 10;
    Chart.defaults.plugins.legend.labels.boxHeight = 10;
    Chart.defaults.plugins.tooltip.backgroundColor = '#1b2340';
    Chart.defaults.plugins.tooltip.borderColor = 'rgba(255,255,255,0.14)';
    Chart.defaults.plugins.tooltip.borderWidth = 1;
    Chart.defaults.plugins.tooltip.padding = 10;
    Chart.defaults.plugins.tooltip.cornerRadius = 8;
    Chart.defaults.maintainAspectRatio = false;
  }

  const eur = (v) => v.toLocaleString('pt-PT', { style: 'currency', currency: 'EUR' });
  const pct = (v) => (v * 100).toLocaleString('pt-PT', { maximumFractionDigits: 1 }) + '%';

  function draw(id, config) {
    if (!available) return;
    const el = document.getElementById(id);
    if (!el) return;
    if (instances[id]) instances[id].destroy();
    instances[id] = new Chart(el, config);
  }

  function gradient(ctx, area, color) {
    const g = ctx.createLinearGradient(0, area.top, 0, area.bottom);
    g.addColorStop(0, color + '55');
    g.addColorStop(1, color + '00');
    return g;
  }

  /** Evolução da banca aposta a aposta. */
  function bank(series, initial) {
    const labels = series.map((p, i) => (i === 0 ? 'Início' : p.date.split('-').reverse().slice(0, 2).join('/')));
    const values = series.map((p) => p.value);
    draw('chartBank', {
      type: 'line',
      data: {
        labels,
        datasets: [
          {
            label: 'Banca',
            data: values,
            borderColor: C.accent,
            borderWidth: 2,
            pointRadius: 0,
            pointHoverRadius: 4,
            tension: 0.25,
            fill: true,
            backgroundColor: (c) => (c.chart.chartArea ? gradient(c.chart.ctx, c.chart.chartArea, '#7c5cff') : 'transparent')
          },
          {
            // Dinheiro posto na banca (inicial ± depósitos/levantamentos)
            label: 'Capital',
            data: series.map((p) => p.capital ?? initial),
            borderColor: 'rgba(255,255,255,0.25)',
            borderDash: [5, 5],
            borderWidth: 1,
            pointRadius: 0,
            fill: false
          }
        ]
      },
      options: {
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: { display: false },
          tooltip: {
            filter: (item) => item.datasetIndex === 0,
            callbacks: {
              title: (items) => {
                const p = series[items[0].dataIndex];
                if (p.move) return p.move.amount > 0 ? 'Depósito' : 'Levantamento';
                return p.bet ? `${p.bet.home} vs ${p.bet.away}` : 'Banca inicial';
              },
              label: (item) => {
                const p = series[item.dataIndex];
                const lines = [`Banca: ${eur(item.parsed.y)}`];
                if (p.move) lines.push(`${p.move.amount > 0 ? '+' : '−'}${eur(Math.abs(p.move.amount))}${p.move.note ? ` · ${p.move.note}` : ''}`);
                if (p.bet) lines.push(`${p.bet.market} @ ${p.bet.odd.toFixed(2)}  (${p.bet.profit >= 0 ? '+' : ''}${eur(p.bet.profit)})`);
                return lines;
              }
            }
          }
        },
        scales: {
          x: { grid: { display: false }, ticks: { maxTicksLimit: 10, autoSkip: true, maxRotation: 0 } },
          y: { ticks: { callback: (v) => v + ' €' } }
        }
      }
    });
  }

  /** Lucro por mês (barras verdes/vermelhas). */
  function monthly(rows, labelFn) {
    draw('chartMonthly', {
      type: 'bar',
      data: {
        labels: rows.map((r) => labelFn(r.key)),
        datasets: [{
          label: 'Lucro',
          data: rows.map((r) => r.profit),
          backgroundColor: rows.map((r) => (r.profit >= 0 ? C.pos + 'cc' : C.neg + 'cc')),
          borderRadius: 8,
          maxBarThickness: 46
        }]
      },
      options: {
        plugins: { legend: { display: false }, tooltip: { callbacks: { label: (i) => eur(i.parsed.y) } } },
        scales: { x: { grid: { display: false } }, y: { ticks: { callback: (v) => v + ' €' } } }
      }
    });
  }

  /** Doughnut com ganhas / perdidas / nulas. */
  function results(s) {
    draw('chartResults', {
      type: 'doughnut',
      data: {
        labels: ['Ganhas', 'Perdidas', 'Nulas'],
        datasets: [{
          data: [s.wins, s.losses, s.voids],
          backgroundColor: [C.pos, C.neg, C.void],
          borderColor: '#0f1629',
          borderWidth: 3,
          hoverOffset: 6
        }]
      },
      options: {
        cutout: '68%',
        plugins: {
          legend: { position: 'right' },
          tooltip: { callbacks: { label: (i) => `${i.label}: ${i.parsed} (${pct(i.parsed / (s.resolved || 1))})` } }
        }
      }
    });
  }

  /** Acerto % (barras) e ROI (linha) por intervalo de odd. */
  function odds(rows) {
    draw('chartOdds', {
      data: {
        labels: rows.map((r) => r.label),
        datasets: [
          {
            type: 'bar', label: 'Taxa de acerto', yAxisID: 'y',
            data: rows.map((r) => r.hitRate * 100),
            backgroundColor: C.accent + 'aa', borderRadius: 8, maxBarThickness: 50
          },
          {
            type: 'line', label: 'ROI', yAxisID: 'y1',
            data: rows.map((r) => r.roi * 100),
            borderColor: C.accent2, backgroundColor: C.accent2, tension: 0.3, pointRadius: 4
          }
        ]
      },
      options: {
        plugins: {
          tooltip: {
            callbacks: {
              label: (i) => `${i.dataset.label}: ${i.parsed.y.toFixed(1)}%`,
              afterBody: (items) => `Apostas: ${rows[items[0].dataIndex].resolved}`
            }
          }
        },
        scales: {
          x: { grid: { display: false } },
          y: { position: 'left', min: 0, max: 100, ticks: { callback: (v) => v + '%' } },
          y1: { position: 'right', grid: { drawOnChartArea: false }, ticks: { callback: (v) => v + '%' } }
        }
      }
    });
  }

  /** Top mercados por lucro (barras horizontais). */
  function markets(rows) {
    const top = [...rows].sort((a, b) => Math.abs(b.profit) - Math.abs(a.profit)).slice(0, 10)
      .sort((a, b) => b.profit - a.profit);
    draw('chartMarkets', {
      type: 'bar',
      data: {
        labels: top.map((r) => r.name),
        datasets: [{
          data: top.map((r) => r.profit),
          backgroundColor: top.map((r) => (r.profit >= 0 ? C.pos + 'cc' : C.neg + 'cc')),
          borderRadius: 6
        }]
      },
      options: {
        indexAxis: 'y',
        plugins: {
          legend: { display: false },
          tooltip: { callbacks: { label: (i) => `${eur(i.parsed.x)} · ${top[i.dataIndex].resolved} apostas` } }
        },
        scales: { x: { ticks: { callback: (v) => v + ' €' } }, y: { grid: { display: false } } }
      }
    });
  }

  /** Banca inicial vs final por mês. */
  function monthBank(rows, labelFn) {
    draw('chartMonthBank', {
      type: 'bar',
      data: {
        labels: rows.map((r) => labelFn(r.key)),
        datasets: [
          { label: 'Banca inicial', data: rows.map((r) => r.startBank), backgroundColor: 'rgba(255,255,255,0.15)', borderRadius: 6, maxBarThickness: 40 },
          { label: 'Banca final', data: rows.map((r) => r.endBank), backgroundColor: C.accent + 'cc', borderRadius: 6, maxBarThickness: 40 }
        ]
      },
      options: {
        plugins: { tooltip: { callbacks: { label: (i) => `${i.dataset.label}: ${eur(i.parsed.y)}` } } },
        scales: { x: { grid: { display: false } }, y: { ticks: { callback: (v) => v + ' €' } } }
      }
    });
  }

  return { bank, monthly, results, odds, markets, monthBank, available };
})();
