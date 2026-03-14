/**
 * StorageManager - localStorage abstraction for LinfaTracker
 */
const StorageManager = {
    KEYS: {
        ENTRIES: 'lymph_entries',
        SETTINGS: 'lymph_settings',
        DISMISSED_ALERTS: 'lymph_alerts_dismissed'
    },

    DEFAULT_SETTINGS: {
        userName: '',
        affectedLimb: 'left_arm',
        alertThresholds: {
            measurementChange: 2,
            painLevel: 7,
            weightChange: 2
        }
    },

    generateId() {
        if (typeof crypto !== 'undefined' && crypto.randomUUID) {
            return crypto.randomUUID();
        }
        return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function(c) {
            const r = Math.random() * 16 | 0;
            const v = c === 'x' ? r : (r & 0x3 | 0x8);
            return v.toString(16);
        });
    },

    getEntries() {
        try {
            const data = localStorage.getItem(this.KEYS.ENTRIES);
            return data ? JSON.parse(data) : [];
        } catch {
            return [];
        }
    },

    saveEntry(entry) {
        try {
            const entries = this.getEntries();
            const index = entries.findIndex(e => e.id === entry.id);
            if (index >= 0) {
                entries[index] = entry;
            } else {
                entry.id = entry.id || this.generateId();
                entries.push(entry);
            }
            entries.sort((a, b) => a.date.localeCompare(b.date));
            localStorage.setItem(this.KEYS.ENTRIES, JSON.stringify(entries));
            return true;
        } catch (e) {
            console.error('Erro ao salvar entrada:', e);
            return false;
        }
    },

    deleteEntry(id) {
        try {
            const entries = this.getEntries().filter(e => e.id !== id);
            localStorage.setItem(this.KEYS.ENTRIES, JSON.stringify(entries));
            return true;
        } catch {
            return false;
        }
    },

    getEntryByDate(dateString) {
        return this.getEntries().find(e => e.date === dateString) || null;
    },

    getSettings() {
        try {
            const data = localStorage.getItem(this.KEYS.SETTINGS);
            if (data) {
                const saved = JSON.parse(data);
                return { ...this.DEFAULT_SETTINGS, ...saved, alertThresholds: { ...this.DEFAULT_SETTINGS.alertThresholds, ...(saved.alertThresholds || {}) } };
            }
            return null;
        } catch {
            return null;
        }
    },

    saveSettings(settings) {
        try {
            localStorage.setItem(this.KEYS.SETTINGS, JSON.stringify(settings));
            return true;
        } catch {
            return false;
        }
    },

    getDismissedAlerts() {
        try {
            const data = localStorage.getItem(this.KEYS.DISMISSED_ALERTS);
            return data ? JSON.parse(data) : [];
        } catch {
            return [];
        }
    },

    dismissAlert(alertId) {
        const dismissed = this.getDismissedAlerts();
        if (!dismissed.includes(alertId)) {
            dismissed.push(alertId);
            localStorage.setItem(this.KEYS.DISMISSED_ALERTS, JSON.stringify(dismissed));
        }
    },

    exportData() {
        return JSON.stringify({
            entries: this.getEntries(),
            settings: this.getSettings(),
            exportDate: new Date().toISOString(),
            version: '1.0'
        }, null, 2);
    },

    importData(jsonString) {
        try {
            const data = JSON.parse(jsonString);
            if (data.entries && Array.isArray(data.entries)) {
                localStorage.setItem(this.KEYS.ENTRIES, JSON.stringify(data.entries));
            }
            if (data.settings) {
                localStorage.setItem(this.KEYS.SETTINGS, JSON.stringify(data.settings));
            }
            return true;
        } catch {
            return false;
        }
    },

    clearAll() {
        localStorage.removeItem(this.KEYS.ENTRIES);
        localStorage.removeItem(this.KEYS.SETTINGS);
        localStorage.removeItem(this.KEYS.DISMISSED_ALERTS);
    },

    getLimbLabels(limb) {
        const isArm = limb.includes('arm');
        const side = limb.includes('left') ? 'esquerdo(a)' : 'direito(a)';
        if (isArm) {
            return {
                name: `Braço ${side}`,
                points: [
                    'Mão (metacarpos)',
                    'Punho',
                    'Antebraço (meio)',
                    'Cotovelo',
                    'Braço (meio)'
                ]
            };
        }
        return {
            name: `Perna ${side}`,
            points: [
                'Pé (metatarsos)',
                'Tornozelo',
                'Panturrilha (meio)',
                'Joelho',
                'Coxa (meio)'
            ]
        };
    }
};
