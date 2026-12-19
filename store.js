/**
 * Camada de dados unificada (localStorage) preparada para futura integração com Supabase.
 * Para migrar para o Supabase no futuro, basta configurar SUPABASE_URL e SUPABASE_ANON_KEY
 * e substituir os métodos de leitura/escrita abaixo pelas chamadas ao cliente @supabase/supabase-js.
 */
(function (global) {
  const KEYS = {
    MASTER_AUTH: 'qs_master_auth',
    SESSION: 'qs_master_session',
    VISITS: 'qs_visits_log',
    LEADS: 'qs_crm_leads',
    FORM_CONFIG: 'qs_capture_form_config',
    IGNORE_DEVICE: 'qs_ignore_master_device',
    MASTER_IP: 'qs_master_ip',
    SUPABASE_CFG: 'qs_supabase_config'
  };

  function getSupabaseConfig() {
    return readJSON(KEYS.SUPABASE_CFG, { enabled: false, url: '', anonKey: '' });
  }

  async function supabaseInsert(table, row) {
    const cfg = getSupabaseConfig();
    if (!cfg.enabled || !cfg.url || !cfg.anonKey) return false;
    try {
      const base = cfg.url.replace(/\/+$/, '');
      const res = await fetch(`${base}/rest/v1/${table}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'apikey': cfg.anonKey,
          'Authorization': `Bearer ${cfg.anonKey}`,
          'Prefer': 'return=minimal'
        },
        body: JSON.stringify(row)
      });
      return res.ok;
    } catch {
      return false;
    }
  }

  // Configuração futura do Supabase
  const SUPABASE_CONFIG = {
    enabled: false,
    url: '', // Ex: 'https://seu-projeto.supabase.co'
    anonKey: '' // Ex: 'eyJhbGciOi...'
  };

  function readJSON(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }

  function writeJSON(key, value) {
    localStorage.setItem(key, JSON.stringify(value));
  }

  async function hashPassword(password) {
    if (global.crypto && global.crypto.subtle) {
      const enc = new TextEncoder().encode(password);
      const buf = await global.crypto.subtle.digest('SHA-256', enc);
      return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
    }
    return btoa(unescape(encodeURIComponent(password)));
  }

  const DEFAULT_FORM_CONFIG = {
    enabled: true,
    placement: 'sidebar-right',
    title: 'Quer ajuda para pagar menos imposto em 2027?',
    subtitle: 'Deixe seu contato para receber uma análise personalizada.',
    buttonText: 'Quero minha análise',
    fontSize: 14,
    bannerUrl: '',
    bannerFormat: 'square', // 'square' | 'vertical' | 'rectangle'
    banners: [], // Até 3 banners: [{ url, format }]
    fields: {
      nome: { enabled: true, required: true, label: 'Nome completo' },
      telefone: { enabled: true, required: true, label: 'WhatsApp / Telefone' },
      email: { enabled: true, required: false, label: 'E-mail' },
      observacao: { enabled: false, required: false, label: 'Profissão / Observação' }
    }
  };

  const QSStore = {
    supabaseConfig: {
      get() {
        return getSupabaseConfig();
      },
      save(cfg) {
        writeJSON(KEYS.SUPABASE_CFG, {
          enabled: !!cfg.enabled,
          url: (cfg.url || '').trim(),
          anonKey: (cfg.anonKey || '').trim()
        });
      },
      async testConnection() {
        const cfg = getSupabaseConfig();
        if (!cfg.url || !cfg.anonKey) throw new Error('Preencha a URL e a Anon Key do Supabase.');
        const base = cfg.url.replace(/\/+$/, '');
        const res = await fetch(`${base}/rest/v1/`, {
          headers: { 'apikey': cfg.anonKey, 'Authorization': `Bearer ${cfg.anonKey}` }
        });
        if (!res.ok) throw new Error(`Erro HTTP ${res.status} ao conectar no Supabase.`);
        return true;
      }
    },

    auth: {
      hasMaster() {
        return !!readJSON(KEYS.MASTER_AUTH, null);
      },
      getMasterEmail() {
        const data = readJSON(KEYS.MASTER_AUTH, null);
        return data ? data.email : null;
      },
      async registerMaster(email, password) {
        if (this.hasMaster()) {
          throw new Error('Já existe uma conta Master cadastrada.');
        }
        const hash = await hashPassword(password);
        const payload = {
          email: email.trim().toLowerCase(),
          passwordHash: hash,
          createdAt: new Date().toISOString()
        };
        writeJSON(KEYS.MASTER_AUTH, payload);
        sessionStorage.setItem(KEYS.SESSION, payload.email);
        localStorage.setItem(KEYS.IGNORE_DEVICE, '1');
        return payload.email;
      },
      async loginMaster(email, password) {
        const saved = readJSON(KEYS.MASTER_AUTH, null);
        if (!saved) throw new Error('Nenhuma conta Master cadastrada.');
        const hash = await hashPassword(password);
        if (saved.email !== email.trim().toLowerCase() || saved.passwordHash !== hash) {
          throw new Error('E-mail ou senha inválidos.');
        }
        sessionStorage.setItem(KEYS.SESSION, saved.email);
        localStorage.setItem(KEYS.IGNORE_DEVICE, '1');
        return saved.email;
      },
      isAuthenticated() {
        const saved = readJSON(KEYS.MASTER_AUTH, null);
        const sessionEmail = sessionStorage.getItem(KEYS.SESSION);
        return !!(saved && sessionEmail && saved.email === sessionEmail);
      },
      logout() {
        sessionStorage.removeItem(KEYS.SESSION);
      }
    },

    visits: {
      async record(locationLabel = 'Calculadora Principal') {
        if (QSStore.auth.hasMaster() || localStorage.getItem(KEYS.IGNORE_DEVICE) === '1') return;
        const masterIp = localStorage.getItem(KEYS.MASTER_IP);
        if (masterIp) {
          try {
            const res = await fetch('https://api.ipify.org?format=json');
            const data = await res.json();
            if (data && data.ip === masterIp) return;
          } catch {}
        }
        const now = new Date();
        const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Desconhecido';
        const lang = navigator.language || 'pt-BR';
        const isMobile = /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent);
        const visits = readJSON(KEYS.VISITS, []);
        visits.unshift({
          id: 'v_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
          timestamp: now.toISOString(),
          hour: now.getHours(),
          date: now.toLocaleDateString('pt-BR'),
          time: now.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }),
          location: locationLabel,
          timezone: tz,
          locale: lang,
          device: isMobile ? 'Mobile' : 'Desktop',
          referrer: document.referrer ? new URL(document.referrer).hostname : 'Acesso direto'
        });
        // Mantém até 1000 registros recentes no localStorage
        if (visits.length > 1000) visits.length = 1000;
        writeJSON(KEYS.VISITS, visits);
        supabaseInsert('visits', visits[0]);
      },
      getAll() {
        return readJSON(KEYS.VISITS, []);
      },
      clear() {
        writeJSON(KEYS.VISITS, []);
      }
    },

    leads: {
      getAll() {
        return readJSON(KEYS.LEADS, []);
      },
      add(lead) {
        const leads = this.getAll();
        const item = {
          id: 'l_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
          nome: (lead.nome || '').trim(),
          telefone: (lead.telefone || '').trim(),
          email: (lead.email || '').trim(),
          observacao: (lead.observacao || '').trim(),
          sourceLocation: lead.sourceLocation || 'Site Principal',
          status: 'Novo',
          notes: '',
          createdAt: new Date().toISOString()
        };
        leads.unshift(item);
        writeJSON(KEYS.LEADS, leads);
        supabaseInsert('leads', item);
        return item;
      },
      update(id, patch) {
        const leads = this.getAll();
        const idx = leads.findIndex(l => l.id === id);
        if (idx === -1) return null;
        leads[idx] = { ...leads[idx], ...patch };
        writeJSON(KEYS.LEADS, leads);
        return leads[idx];
      },
      remove(id) {
        const leads = this.getAll().filter(l => l.id !== id);
        writeJSON(KEYS.LEADS, leads);
      }
    },

    formConfig: {
      getSlot(slot) {
        const key = slot === 'footer' ? 'qs_capture_form_footer' : 'qs_capture_form_config';
        const saved = readJSON(key, null);
        const base = JSON.parse(JSON.stringify(DEFAULT_FORM_CONFIG));
        if (slot === 'footer' && !saved) {
          base.enabled = false;
          base.placement = 'footer';
        }
        if (!saved) return base;
        return {
          ...base,
          ...saved,
          placement: slot === 'footer' ? 'footer' : 'sidebar-right',
          fields: { ...base.fields, ...(saved.fields || {}) }
        };
      },
      saveSlot(slot, config) {
        const key = slot === 'footer' ? 'qs_capture_form_footer' : 'qs_capture_form_config';
        writeJSON(key, { ...config, placement: slot === 'footer' ? 'footer' : 'sidebar-right' });
      },
      get() {
        return this.getSlot('sidebar-right');
      },
      save(config) {
        this.saveSlot(config.placement === 'footer' ? 'footer' : 'sidebar-right', config);
      }
    }
  };

  global.QSStore = QSStore;
})(window);
