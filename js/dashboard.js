/**
 * Dashboard - Charts and history for LinfaTracker
 */
const Dashboard = {
    chart: null,
    weightChart: null,
    waterChart: null,
    currentRange: 30,

    render(containerId) {
        const container = document.getElementById(containerId);
        const entries = StorageManager.getEntries();

        container.innerHTML = `
            <h2 class="card-title mb-16">Painel</h2>

            <div id="summary-cards" class="summary-cards"></div>

            <div id="streak-container" class="card"></div>

            <div class="date-filter">
                <button class="btn btn-secondary btn-sm" onclick="Dashboard.setRange(7)">7 dias</button>
                <button class="btn btn-secondary btn-sm active" onclick="Dashboard.setRange(30)">30 dias</button>
                <button class="btn btn-secondary btn-sm" onclick="Dashboard.setRange(90)">90 dias</button>
                <button class="btn btn-secondary btn-sm" onclick="Dashboard.setRange(0)">Tudo</button>
            </div>

            <div class="chart-container">
                <h3 class="card-title">Medições ao Longo do Tempo</h3>
                <canvas id="measurements-chart"></canvas>
            </div>

            <div class="chart-container">
                <h3 class="card-title">Peso</h3>
                <canvas id="weight-chart"></canvas>
            </div>

            <div class="chart-container">
                <h3 class="card-title">Ingestão de Água (L)</h3>
                <canvas id="water-chart"></canvas>
            </div>

            <div class="card">
                <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px;">
                    <h3 class="card-title" style="margin-bottom: 0;">Histórico</h3>
                    <button class="btn btn-secondary btn-sm" onclick="Dashboard.exportCSV()">Exportar</button>
                </div>
                <div style="overflow-x: auto;">
                    <table class="history-table" id="history-table">
                        <thead>
                            <tr>
                                <th>Data</th>
                                <th>Dor</th>
                                <th>Inchaço</th>
                                <th>Atividades</th>
                                <th>Ações</th>
                            </tr>
                        </thead>
                        <tbody id="history-body"></tbody>
                    </table>
                </div>
                <div id="no-history" class="no-data hidden">
                    <div class="no-data-icon">&#128203;</div>
                    <p>Nenhum registro encontrado. Comece na aba "Registro".</p>
                </div>
            </div>
        `;

        this.renderSummary(entries);
        this.renderStreak(entries);
        this.renderCharts(entries);
        this.renderHistory(entries);
    },

    renderSummary(entries) {
        const container = document.getElementById('summary-cards');
        if (entries.length === 0) {
            container.innerHTML = `
                <div class="summary-card"><div class="summary-value">--</div><div class="summary-label">Último registro</div></div>
                <div class="summary-card"><div class="summary-value">--</div><div class="summary-label">Dor média (7d)</div></div>
                <div class="summary-card"><div class="summary-value">--</div><div class="summary-label">Registros</div></div>
            `;
            return;
        }

        const last = entries[entries.length - 1];
        const recent7 = entries.slice(-7);
        const avgPain = (recent7.reduce((s, e) => s + (e.painLevel || 0), 0) / recent7.length).toFixed(1);

        // Trend calculation
        let trend = '--';
        if (entries.length >= 2) {
            const prev = entries[entries.length - 2];
            if (last.measurements && prev.measurements && last.measurements.limb === prev.measurements.limb) {
                const lastAvg = last.measurements.points.filter(p => p.value).reduce((s, p) => s + p.value, 0) / last.measurements.points.filter(p => p.value).length;
                const prevAvg = prev.measurements.points.filter(p => p.value).reduce((s, p) => s + p.value, 0) / prev.measurements.points.filter(p => p.value).length;
                if (lastAvg > prevAvg + 0.5) trend = '&#8593; Aumento';
                else if (lastAvg < prevAvg - 0.5) trend = '&#8595; Redução';
                else trend = '&#8596; Estável';
            }
        }

        container.innerHTML = `
            <div class="summary-card">
                <div class="summary-value">${AlertEngine._formatDate(last.date)}</div>
                <div class="summary-label">Último registro</div>
            </div>
            <div class="summary-card">
                <div class="summary-value ${parseFloat(avgPain) <= 3 ? 'pain-low' : parseFloat(avgPain) <= 6 ? 'pain-medium' : 'pain-high'}">${avgPain}</div>
                <div class="summary-label">Dor média (7d)</div>
            </div>
            <div class="summary-card">
                <div class="summary-value">${trend}</div>
                <div class="summary-label">Tendência medidas</div>
            </div>
            <div class="summary-card">
                <div class="summary-value">${entries.length}</div>
                <div class="summary-label">Total registros</div>
            </div>
        `;
    },

    renderStreak(entries) {
        const container = document.getElementById('streak-container');
        const today = new Date();
        const days = [];

        for (let i = 13; i >= 0; i--) {
            const d = new Date(today);
            d.setDate(d.getDate() - i);
            const dateStr = d.toISOString().split('T')[0];
            const hasEntry = entries.some(e => e.date === dateStr);
            const dayNum = d.getDate();
            days.push({ dateStr, hasEntry, dayNum });
        }

        const streak = this._calculateStreak(entries);

        container.innerHTML = `
            <div class="card-title">Sequência de Registros</div>
            <p style="font-size: 0.85rem; color: var(--text-light); margin-bottom: 12px;">
                Sequência atual: <strong>${streak} dia(s)</strong>
            </p>
            <div class="streak-bar">
                ${days.map(d => `
                    <div class="streak-day ${d.hasEntry ? 'filled' : 'empty'}" title="${d.dateStr}">
                        ${d.dayNum}
                    </div>
                `).join('')}
            </div>
        `;
    },

    _calculateStreak(entries) {
        if (entries.length === 0) return 0;
        let streak = 0;
        const today = new Date();
        today.setHours(12, 0, 0, 0);

        for (let i = 0; i <= 365; i++) {
            const d = new Date(today);
            d.setDate(d.getDate() - i);
            const dateStr = d.toISOString().split('T')[0];
            if (entries.some(e => e.date === dateStr)) {
                streak++;
            } else if (i > 0) {
                break;
            }
        }
        return streak;
    },

    setRange(days) {
        this.currentRange = days;
        document.querySelectorAll('.date-filter .btn').forEach(btn => btn.classList.remove('active'));
        event.target.classList.add('active');
        const entries = StorageManager.getEntries();
        this.renderCharts(entries);
        this.renderHistory(entries);
    },

    _filterByRange(entries) {
        if (this.currentRange === 0) return entries;
        const cutoff = new Date();
        cutoff.setDate(cutoff.getDate() - this.currentRange);
        const cutoffStr = cutoff.toISOString().split('T')[0];
        return entries.filter(e => e.date >= cutoffStr);
    },

    renderCharts(entries) {
        const filtered = this._filterByRange(entries);

        this._renderMeasurementsChart(filtered);
        this._renderWeightChart(filtered);
        this._renderWaterChart(filtered);
    },

    _renderMeasurementsChart(entries) {
        const canvas = document.getElementById('measurements-chart');
        if (!canvas) return;

        if (this.chart) this.chart.destroy();

        const withMeasurements = entries.filter(e => e.measurements && e.measurements.points);
        if (withMeasurements.length === 0) {
            canvas.parentElement.querySelector('.card-title').insertAdjacentHTML('afterend', '<p class="no-data" style="padding: 20px;">Sem dados de medição ainda.</p>');
            return;
        }

        const labels = withMeasurements.map(e => AlertEngine._formatDate(e.date));
        const colors = ['#0d9488', '#3b82f6', '#f59e0b', '#ef4444', '#8b5cf6'];
        const settings = StorageManager.getSettings() || StorageManager.DEFAULT_SETTINGS;
        const limbInfo = StorageManager.getLimbLabels(settings.affectedLimb);

        const datasets = limbInfo.points.map((pointName, i) => ({
            label: pointName,
            data: withMeasurements.map(e => e.measurements.points[i] ? e.measurements.points[i].value : null),
            borderColor: colors[i],
            backgroundColor: colors[i] + '20',
            tension: 0.3,
            spanGaps: true
        }));

        this.chart = new Chart(canvas, {
            type: 'line',
            data: { labels, datasets },
            options: {
                responsive: true,
                maintainAspectRatio: true,
                plugins: {
                    legend: { position: 'bottom', labels: { boxWidth: 12, font: { size: 11 } } }
                },
                scales: {
                    y: { title: { display: true, text: 'cm' }, beginAtZero: false }
                }
            }
        });
    },

    _renderWeightChart(entries) {
        const canvas = document.getElementById('weight-chart');
        if (!canvas) return;

        if (this.weightChart) this.weightChart.destroy();

        const withWeight = entries.filter(e => e.weight);
        if (withWeight.length === 0) return;

        this.weightChart = new Chart(canvas, {
            type: 'line',
            data: {
                labels: withWeight.map(e => AlertEngine._formatDate(e.date)),
                datasets: [{
                    label: 'Peso (kg)',
                    data: withWeight.map(e => e.weight),
                    borderColor: '#8b5cf6',
                    backgroundColor: '#8b5cf620',
                    tension: 0.3,
                    fill: true
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: true,
                plugins: { legend: { display: false } },
                scales: { y: { title: { display: true, text: 'kg' }, beginAtZero: false } }
            }
        });
    },

    _renderWaterChart(entries) {
        const canvas = document.getElementById('water-chart');
        if (!canvas) return;

        if (this.waterChart) this.waterChart.destroy();

        const withWater = entries.filter(e => e.waterIntake !== undefined && e.waterIntake !== null);
        if (withWater.length === 0) return;

        this.waterChart = new Chart(canvas, {
            type: 'bar',
            data: {
                labels: withWater.map(e => AlertEngine._formatDate(e.date)),
                datasets: [{
                    label: 'Água (L)',
                    data: withWater.map(e => e.waterIntake),
                    backgroundColor: withWater.map(e => e.waterIntake >= 1.5 ? '#0d948880' : '#f59e0b80'),
                    borderColor: withWater.map(e => e.waterIntake >= 1.5 ? '#0d9488' : '#f59e0b'),
                    borderWidth: 1
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: true,
                plugins: {
                    legend: { display: false },
                    annotation: {
                        annotations: {
                            line1: {
                                type: 'line', yMin: 1.5, yMax: 1.5,
                                borderColor: '#ef4444', borderDash: [5, 5], borderWidth: 1,
                                label: { content: 'Mínimo recomendado', enabled: true }
                            }
                        }
                    }
                },
                scales: { y: { title: { display: true, text: 'Litros' }, beginAtZero: true } }
            }
        });
    },

    renderHistory(entries) {
        const filtered = this._filterByRange(entries).sort((a, b) => b.date.localeCompare(a.date));
        const tbody = document.getElementById('history-body');
        const noHistory = document.getElementById('no-history');
        const table = document.getElementById('history-table');

        if (filtered.length === 0) {
            table.classList.add('hidden');
            noHistory.classList.remove('hidden');
            return;
        }

        table.classList.remove('hidden');
        noHistory.classList.add('hidden');

        const swellingLabels = { 'nenhum': 'Nenhum', 'leve': 'Leve', 'moderado': 'Moderado', 'severo': 'Severo' };

        tbody.innerHTML = filtered.map(entry => {
            const actCount = entry.activities ?
                [entry.activities.compressionGarment, entry.activities.manualDrainage, entry.activities.exercises, entry.activities.skinCare].filter(Boolean).length : 0;

            return `
                <tr>
                    <td>${AlertEngine._formatDate(entry.date)}</td>
                    <td><span class="${entry.painLevel <= 3 ? 'pain-low' : entry.painLevel <= 6 ? 'pain-medium' : 'pain-high'}">${entry.painLevel}/10</span></td>
                    <td>${swellingLabels[entry.swellingLevel] || '--'}</td>
                    <td>${actCount}/4</td>
                    <td class="actions">
                        <button class="btn btn-secondary btn-sm" onclick="DailyEntry.editEntry('${entry.id}')">Editar</button>
                        <button class="btn btn-danger btn-sm" onclick="Dashboard.deleteEntry('${entry.id}')">Excluir</button>
                    </td>
                </tr>
            `;
        }).join('');
    },

    deleteEntry(id) {
        if (confirm('Tem certeza que deseja excluir este registro?')) {
            StorageManager.deleteEntry(id);
            this.render('dashboard-container');
            App.showToast('Registro excluído.', 'info');
        }
    },

    exportCSV() {
        const data = StorageManager.exportData();
        const blob = new Blob([data], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `linfatracker_dados_${new Date().toISOString().split('T')[0]}.json`;
        a.click();
        URL.revokeObjectURL(url);
        App.showToast('Dados exportados!', 'success');
    }
};
