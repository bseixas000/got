/**
 * AlertEngine - Intelligent alert system for LinfaTracker
 */
const AlertEngine = {
    evaluate(currentEntry, allEntries, settings) {
        const alerts = [];
        const thresholds = settings.alertThresholds || StorageManager.DEFAULT_SETTINGS.alertThresholds;

        if (currentEntry) {
            this._checkMeasurementIncrease(currentEntry, allEntries, thresholds, alerts);
            this._checkMeasurementTrend(allEntries, thresholds, alerts);
            this._checkHighPain(currentEntry, thresholds, alerts);
            this._checkInfectionSigns(currentEntry, alerts);
            this._checkWeightChange(currentEntry, allEntries, thresholds, alerts);
            this._checkLowWater(currentEntry, alerts);
            this._checkNoCompression(currentEntry, alerts);
        }

        this._checkMissedTracking(allEntries, alerts);

        return alerts;
    },

    evaluateAll(settings) {
        const entries = StorageManager.getEntries();
        const latest = entries.length > 0 ? entries[entries.length - 1] : null;
        return this.evaluate(latest, entries, settings);
    },

    _checkMeasurementIncrease(current, allEntries, thresholds, alerts) {
        const sorted = allEntries.filter(e => e.date < current.date).sort((a, b) => b.date.localeCompare(a.date));
        if (sorted.length === 0) return;

        const previous = sorted[0];
        if (!current.measurements || !previous.measurements) return;
        if (current.measurements.limb !== previous.measurements.limb) return;

        current.measurements.points.forEach((point, i) => {
            const prevPoint = previous.measurements.points[i];
            if (prevPoint && point.value && prevPoint.value) {
                const diff = point.value - prevPoint.value;
                if (diff >= thresholds.measurementChange) {
                    alerts.push({
                        id: `measure_increase_${current.date}_${i}`,
                        type: 'warning',
                        title: 'Aumento de Medição',
                        message: `${point.label}: aumento de ${diff.toFixed(1)}cm comparado ao registro anterior (${prevPoint.value}cm → ${point.value}cm).`,
                        date: current.date
                    });
                }
            }
        });
    },

    _checkMeasurementTrend(allEntries, thresholds, alerts) {
        if (allEntries.length < 3) return;

        const recent = allEntries.slice(-3);
        if (!recent.every(e => e.measurements && e.measurements.points)) return;
        if (!recent.every(e => e.measurements.limb === recent[0].measurements.limb)) return;

        const numPoints = recent[0].measurements.points.length;
        for (let i = 0; i < numPoints; i++) {
            const values = recent.map(e => e.measurements.points[i] ? e.measurements.points[i].value : null);
            if (values.every(v => v !== null) && values[2] > values[1] && values[1] > values[0]) {
                const totalIncrease = values[2] - values[0];
                if (totalIncrease >= thresholds.measurementChange) {
                    alerts.push({
                        id: `measure_trend_${recent[2].date}_${i}`,
                        type: 'warning',
                        title: 'Tendência de Aumento',
                        message: `${recent[0].measurements.points[i].label}: aumento contínuo nos últimos 3 registros (+${totalIncrease.toFixed(1)}cm). Considere consultar seu médico.`,
                        date: recent[2].date
                    });
                }
            }
        }
    },

    _checkHighPain(current, thresholds, alerts) {
        if (current.painLevel >= thresholds.painLevel) {
            alerts.push({
                id: `high_pain_${current.date}`,
                type: 'warning',
                title: 'Nível de Dor Elevado',
                message: `Dor registrada em ${current.painLevel}/10. Se persistir, procure orientação médica.`,
                date: current.date
            });
        }
    },

    _checkInfectionSigns(current, alerts) {
        if (!current.symptoms) return;

        const signs = [
            current.symptoms.redness,
            current.symptoms.warmth,
            current.painLevel > 5
        ].filter(Boolean).length;

        if (signs >= 2) {
            alerts.push({
                id: `infection_${current.date}`,
                type: 'critical',
                title: 'Possíveis Sinais de Infecção',
                message: 'Foram detectados sinais que podem indicar infecção (vermelhidão, calor, dor elevada). PROCURE ATENDIMENTO MÉDICO IMEDIATAMENTE. Celulite/erisipela são emergências em pacientes com linfedema.',
                date: current.date
            });
        }
    },

    _checkMissedTracking(allEntries, alerts) {
        if (allEntries.length === 0) {
            alerts.push({
                id: 'no_entries',
                type: 'info',
                title: 'Comece a Registrar',
                message: 'Você ainda não tem registros. Comece seu acompanhamento diário na aba "Registro".',
                date: new Date().toISOString().split('T')[0]
            });
            return;
        }

        const lastDate = new Date(allEntries[allEntries.length - 1].date + 'T12:00:00');
        const today = new Date();
        today.setHours(12, 0, 0, 0);
        const diffDays = Math.floor((today - lastDate) / (1000 * 60 * 60 * 24));

        if (diffDays >= 2) {
            alerts.push({
                id: `missed_${today.toISOString().split('T')[0]}`,
                type: 'info',
                title: 'Registro em Atraso',
                message: `Seu último registro foi há ${diffDays} dias. Manter o acompanhamento diário é importante para o tratamento.`,
                date: today.toISOString().split('T')[0]
            });
        }
    },

    _checkWeightChange(current, allEntries, thresholds, alerts) {
        if (!current.weight) return;

        const recentWithWeight = allEntries
            .filter(e => e.weight && e.date < current.date)
            .slice(-7);

        if (recentWithWeight.length === 0) return;

        const avgWeight = recentWithWeight.reduce((sum, e) => sum + e.weight, 0) / recentWithWeight.length;
        const diff = Math.abs(current.weight - avgWeight);

        if (diff >= thresholds.weightChange) {
            const direction = current.weight > avgWeight ? 'aumento' : 'diminuição';
            alerts.push({
                id: `weight_${current.date}`,
                type: 'warning',
                title: 'Variação de Peso',
                message: `${direction} de ${diff.toFixed(1)}kg em relação à média dos últimos 7 dias (${avgWeight.toFixed(1)}kg). Variações significativas de peso podem afetar o linfedema.`,
                date: current.date
            });
        }
    },

    _checkLowWater(current, alerts) {
        if (current.waterIntake !== undefined && current.waterIntake < 1.5) {
            alerts.push({
                id: `low_water_${current.date}`,
                type: 'info',
                title: 'Hidratação Insuficiente',
                message: `Ingestão de ${current.waterIntake}L de água. Recomenda-se pelo menos 1,5-2L por dia. A hidratação adequada é importante para o sistema linfático.`,
                date: current.date
            });
        }
    },

    _checkNoCompression(current, alerts) {
        if (current.activities && !current.activities.compressionGarment) {
            alerts.push({
                id: `no_compression_${current.date}`,
                type: 'info',
                title: 'Malha Compressiva',
                message: 'A malha compressiva não foi utilizada hoje. O uso regular é fundamental no tratamento do linfedema. Consulte seu médico sobre a recomendação.',
                date: current.date
            });
        }
    },

    renderAlerts(containerId) {
        const container = document.getElementById(containerId);
        const settings = StorageManager.getSettings() || StorageManager.DEFAULT_SETTINGS;
        const alerts = this.evaluateAll(settings);
        const dismissed = StorageManager.getDismissedAlerts();
        const activeAlerts = alerts.filter(a => !dismissed.includes(a.id));

        // Update badge
        const badge = document.getElementById('alert-badge');
        if (badge) {
            const count = activeAlerts.filter(a => a.type !== 'info').length;
            badge.textContent = count;
            badge.classList.toggle('hidden', count === 0);
        }

        // Update critical banner
        const banner = document.getElementById('critical-banner');
        const criticals = activeAlerts.filter(a => a.type === 'critical');
        if (banner) {
            if (criticals.length > 0) {
                banner.textContent = criticals[0].title + ': ' + criticals[0].message;
                banner.classList.remove('hidden');
                banner.onclick = () => App.navigate('alertas');
            } else {
                banner.classList.add('hidden');
            }
        }

        if (!container) return;

        if (activeAlerts.length === 0) {
            container.innerHTML = `
                <div class="no-data">
                    <div class="no-data-icon">&#9989;</div>
                    <p>Nenhum alerta ativo. Continue com o acompanhamento!</p>
                </div>
            `;
            return;
        }

        // Sort: critical first, then warning, then info
        const order = { critical: 0, warning: 1, info: 2 };
        activeAlerts.sort((a, b) => order[a.type] - order[b.type]);

        container.innerHTML = '<h2 class="card-title mb-16">Alertas</h2>' +
            activeAlerts.map(alert => `
                <div class="alert-card alert-${alert.type}">
                    <div>
                        <div class="alert-title">${alert.title}</div>
                        <div class="alert-message">${alert.message}</div>
                        <div class="alert-date">${this._formatDate(alert.date)}</div>
                    </div>
                    <button class="alert-dismiss" onclick="AlertEngine.dismiss('${alert.id}')" title="Dispensar">&#10005;</button>
                </div>
            `).join('');
    },

    dismiss(alertId) {
        StorageManager.dismissAlert(alertId);
        this.renderAlerts('alerts-container');
    },

    _formatDate(dateStr) {
        if (!dateStr) return '';
        const parts = dateStr.split('-');
        return `${parts[2]}/${parts[1]}/${parts[0]}`;
    }
};
