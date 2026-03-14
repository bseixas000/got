/**
 * App - Main application bootstrap for LinfaTracker
 */
const App = {
    currentSection: 'registro',

    init() {
        // Check first run
        const settings = StorageManager.getSettings();
        if (!settings) {
            document.getElementById('onboarding-modal').classList.remove('hidden');
        } else {
            this._initSections();
        }
    },

    _initSections() {
        DailyEntry.render('daily-entry-container');
        AlertEngine.renderAlerts('alerts-container');
        Tips.render('tips-container');
        Doctors.render('doctors-container');
        Resources.render('resources-container');
        // Dashboard rendered on first visit to avoid Chart.js issues with hidden canvas
    },

    saveOnboarding() {
        const name = document.getElementById('onb-name').value.trim();
        const limb = document.getElementById('onb-limb').value;

        const settings = {
            ...StorageManager.DEFAULT_SETTINGS,
            userName: name || 'Usuário',
            affectedLimb: limb
        };

        StorageManager.saveSettings(settings);
        document.getElementById('onboarding-modal').classList.add('hidden');
        this._initSections();
        this.showToast(`Bem-vindo(a), ${settings.userName}!`, 'success');
    },

    navigate(section) {
        // Hide all sections
        document.querySelectorAll('.section').forEach(s => s.classList.add('hidden'));

        // Show target section
        const target = document.getElementById(`section-${section}`);
        if (target) {
            target.classList.remove('hidden');
        }

        // Update nav buttons
        document.querySelectorAll('.nav-btn').forEach(btn => {
            btn.classList.toggle('active', btn.getAttribute('data-section') === section);
        });

        this.currentSection = section;

        // Render dashboard on first visit (Chart.js needs visible canvas)
        if (section === 'painel') {
            Dashboard.render('dashboard-container');
        }

        // Refresh alerts when visiting alerts tab
        if (section === 'alertas') {
            AlertEngine.renderAlerts('alerts-container');
        }

        // Scroll to top
        window.scrollTo(0, 0);
    },

    toggleSettings() {
        const panel = document.getElementById('settings-panel');
        const isHidden = panel.classList.contains('hidden');

        if (isHidden) {
            const settings = StorageManager.getSettings() || StorageManager.DEFAULT_SETTINGS;
            document.getElementById('set-name').value = settings.userName || '';
            document.getElementById('set-limb').value = settings.affectedLimb || 'left_arm';
            document.getElementById('set-measure-threshold').value = settings.alertThresholds.measurementChange;
            document.getElementById('set-pain-threshold').value = settings.alertThresholds.painLevel;
            document.getElementById('set-weight-threshold').value = settings.alertThresholds.weightChange;
        }

        panel.classList.toggle('hidden');
    },

    saveSettings() {
        const settings = {
            userName: document.getElementById('set-name').value.trim() || 'Usuário',
            affectedLimb: document.getElementById('set-limb').value,
            alertThresholds: {
                measurementChange: parseFloat(document.getElementById('set-measure-threshold').value) || 2,
                painLevel: parseInt(document.getElementById('set-pain-threshold').value) || 7,
                weightChange: parseFloat(document.getElementById('set-weight-threshold').value) || 2
            }
        };

        StorageManager.saveSettings(settings);
        this.toggleSettings();
        this.showToast('Configurações salvas!', 'success');

        // Re-render sections that depend on settings
        DailyEntry.render('daily-entry-container');
        AlertEngine.renderAlerts('alerts-container');
    },

    exportData() {
        const data = StorageManager.exportData();
        const blob = new Blob([data], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `linfatracker_backup_${new Date().toISOString().split('T')[0]}.json`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
        this.showToast('Dados exportados com sucesso!', 'success');
    },

    importData(event) {
        const file = event.target.files[0];
        if (!file) return;

        const reader = new FileReader();
        reader.onload = (e) => {
            if (StorageManager.importData(e.target.result)) {
                this.showToast('Dados importados com sucesso!', 'success');
                this._initSections();
            } else {
                this.showToast('Erro ao importar dados. Verifique o arquivo.', 'error');
            }
        };
        reader.readAsText(file);
        event.target.value = '';
    },

    clearAllData() {
        if (confirm('Tem certeza que deseja apagar TODOS os dados? Esta ação não pode ser desfeita.')) {
            if (confirm('Última chance! Todos os registros serão perdidos permanentemente.')) {
                StorageManager.clearAll();
                this.showToast('Todos os dados foram apagados.', 'info');
                location.reload();
            }
        }
    },

    showToast(message, type) {
        const toast = document.getElementById('toast');
        toast.textContent = message;
        toast.className = `toast toast-${type || 'info'}`;
        toast.classList.remove('hidden');

        clearTimeout(this._toastTimeout);
        this._toastTimeout = setTimeout(() => {
            toast.classList.add('hidden');
        }, 3000);
    }
};

// Initialize on DOM ready
document.addEventListener('DOMContentLoaded', () => App.init());
