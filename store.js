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
    SUPABASE_CFG: 'qs_supabase_config',
    USERS: 'qs_panel_users',
    TWO_FA: 'qs_master_2fa'
  };

  function getSupabaseConfig() {
    return SUPABASE_CONFIG;
  }

  function getSupabaseHeaders(anonKey, extra = {}) {
    const h = { 'apikey': anonKey, ...extra };
    if (anonKey.startsWith('eyJ')) {
      h['Authorization'] = `Bearer ${anonKey}`;
    }
    return h;
  }

  async function supabaseInsert(table, row) {
    const cfg = getSupabaseConfig();
    if (!cfg.enabled || !cfg.url || !cfg.anonKey) return false;
    try {
      const base = cfg.url.replace(/\/+$/, '');
      const res = await fetch(`${base}/rest/v1/${table}`, {
        method: 'POST',
        headers: getSupabaseHeaders(cfg.anonKey, {
          'Content-Type': 'application/json',
          'Prefer': 'return=minimal'
        }),
        body: JSON.stringify(row),
        keepalive: true
      });
      return res.ok;
    } catch {
      return false;
    }
  }

  async function supabaseUpsertFormConfig(slot, config) {
    const cfg = getSupabaseConfig();
    if (!cfg.enabled || !cfg.url || !cfg.anonKey) return false;
    try {
      const base = cfg.url.replace(/\/+$/, '');
      const res = await fetch(`${base}/rest/v1/form_configs`, {
        method: 'POST',
        headers: getSupabaseHeaders(cfg.anonKey, {
          'Content-Type': 'application/json',
          'Prefer': 'resolution=merge-duplicates,return=minimal'
        }),
        body: JSON.stringify({ id: slot, config })
      });
      return res.ok;
    } catch {
      return false;
    }
  }

  // Configuração do Supabase
  const SUPABASE_CONFIG = {
    enabled: true,
    url: 'https://dzwtnvprrxhgvxmhbwrv.supabase.co',
    anonKey: 'sb_publishable_8khSuHsZVC9SrCGl2df6-w_GEPfdLha'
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
    bannerUrl: 'banner.jpeg',
    bannerFormat: 'square', // 'square' | 'vertical' | 'rectangle'
    banners: [], // Até 3 banners: [{ url, format }]
    redirectType: 'none', // 'none' | 'url' | 'whatsapp'
    redirectUrl: '',
    redirectWhatsapp: '',
    redirectMessage: 'Olá, gostaria de uma consultoria personalizada sobre CNPJ Técnico',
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
        const res = await fetch(`${base}/rest/v1/leads?select=id&limit=1`, {
          headers: getSupabaseHeaders(cfg.anonKey)
        });
        if (!res.ok) {
          let detail = '';
          try { detail = await res.text(); } catch {}
          throw new Error(`Erro HTTP ${res.status} ao conectar no Supabase. ${detail}`);
        }
        return true;
      }
    },

    auth: {
      hasMaster() {
        return true;
      },
      getMasterEmail() {
        return 'oconsultordigital@yahoo.com.br';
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
        const cleanEmail = email.trim().toLowerCase();
        if (cleanEmail === 'oconsultordigital@yahoo.com.br' && window.supabase) {
          try {
            const cfg = getSupabaseConfig();
            const sb = window.supabase.createClient(cfg.url, cfg.anonKey);
            const { data, error } = await sb.auth.signInWithPassword({ email: cleanEmail, password });
            if (!error && data && data.user) {
              return { email: cleanEmail, role: 'Master' };
            }
          } catch (e) { /* fallback para hash local */ }
        }
        const hash = await hashPassword(password);
        if (cleanEmail === 'oconsultordigital@yahoo.com.br' && hash === '587ebfa1591bbe6cadfd6f70d3f6264a96274becf3425e5faaa05765ca278f54') {
          return { email: cleanEmail, role: 'Master' };
        }
        const saved = readJSON(KEYS.MASTER_AUTH, null);
        if (saved && saved.email === cleanEmail && saved.passwordHash === hash) {
          return { email: saved.email, role: 'Master' };
        }
        const users = readJSON(KEYS.USERS, []);
        const found = users.find(u => u.email === cleanEmail && u.passwordHash === hash);
        if (found) {
          return { email: found.email, role: found.role || 'Visualizador' };
        }
        throw new Error('E-mail ou senha inválidos.');
      },
      async resetMasterPassword(email) {
        if (!window.supabase) throw new Error('Biblioteca do Supabase não carregada.');
        const cleanEmail = (email || 'oconsultordigital@yahoo.com.br').trim().toLowerCase();
        const cfg = getSupabaseConfig();
        const sb = window.supabase.createClient(cfg.url, cfg.anonKey);
        const { error } = await sb.auth.resetPasswordForEmail(cleanEmail, {
          redirectTo: window.location.origin + '/master'
        });
        if (error) throw new Error(error.message);
        return true;
      },
      async updateMasterPassword(newPassword) {
        if (!window.supabase) throw new Error('Biblioteca do Supabase não carregada.');
        const cfg = getSupabaseConfig();
        const sb = window.supabase.createClient(cfg.url, cfg.anonKey);
        const { error } = await sb.auth.updateUser({ password: newPassword });
        if (error) throw new Error(error.message);
        return true;
      },
      async sendEmail2FA(email) {
        if (!window.supabase) throw new Error('Biblioteca do Supabase não carregada.');
        const cfg = getSupabaseConfig();
        const sb = window.supabase.createClient(cfg.url, cfg.anonKey);
        const { error } = await sb.auth.signInWithOtp({ email: email.trim().toLowerCase() });
        if (error) throw new Error(error.message);
        return true;
      },
      async verifyEmail2FA(email, token) {
        if (!window.supabase) throw new Error('Biblioteca do Supabase não carregada.');
        const cfg = getSupabaseConfig();
        const sb = window.supabase.createClient(cfg.url, cfg.anonKey);
        const { error } = await sb.auth.verifyOtp({
          email: email.trim().toLowerCase(),
          token: token.trim(),
          type: 'email'
        });
        if (error) throw new Error('Código 2FA inválido ou expirado.');
        return true;
      },
      completeLogin(email, role) {
        sessionStorage.setItem(KEYS.SESSION, email);
        sessionStorage.setItem('qs_session_role', role || 'Master');
        localStorage.setItem(KEYS.IGNORE_DEVICE, '1');
      },
      getSessionRole() {
        return sessionStorage.getItem('qs_session_role') || 'Master';
      },
      async changePassword(currentPass, newPass) {
        const email = sessionStorage.getItem(KEYS.SESSION);
        const hashOld = await hashPassword(currentPass);
        const hashNew = await hashPassword(newPass);
        const saved = readJSON(KEYS.MASTER_AUTH, null);
        if (saved && saved.email === email) {
          if (saved.passwordHash !== hashOld) throw new Error('Senha atual incorreta.');
          saved.passwordHash = hashNew;
          writeJSON(KEYS.MASTER_AUTH, saved);
          return true;
        }
        const users = readJSON(KEYS.USERS, []);
        const idx = users.findIndex(u => u.email === email);
        if (idx !== -1) {
          if (users[idx].passwordHash !== hashOld) throw new Error('Senha atual incorreta.');
          users[idx].passwordHash = hashNew;
          writeJSON(KEYS.USERS, users);
          return true;
        }
        throw new Error('Usuário não encontrado.');
      },
      get2FA() {
        return readJSON(KEYS.TWO_FA, { enabled: false, method: 'email', secret: '' });
      },
      save2FA(cfg) {
        writeJSON(KEYS.TWO_FA, cfg);
      },
      getUsers() {
        return readJSON(KEYS.USERS, []);
      },
      async addUser(email, password, role) {
        const clean = email.trim().toLowerCase();
        const saved = readJSON(KEYS.MASTER_AUTH, null);
        if (saved && saved.email === clean) throw new Error('Este e-mail já é o Master.');
        const users = this.getUsers();
        if (users.some(u => u.email === clean)) throw new Error('Usuário já cadastrado.');
        const hash = await hashPassword(password);
        users.push({ id: 'u_' + Date.now(), email: clean, passwordHash: hash, role: role || 'Visualizador', createdAt: new Date().toISOString() });
        writeJSON(KEYS.USERS, users);
      },
      updateUserRole(id, role) {
        const users = this.getUsers();
        const u = users.find(x => x.id === id);
        if (u) { u.role = role; writeJSON(KEYS.USERS, users); }
      },
      removeUser(id) {
        writeJSON(KEYS.USERS, this.getUsers().filter(x => x.id !== id));
      },
      isAuthenticated() {
        const sessionEmail = sessionStorage.getItem(KEYS.SESSION);
        if (!sessionEmail) return false;
        const saved = readJSON(KEYS.MASTER_AUTH, null);
        if (saved && saved.email === sessionEmail) return true;
        return readJSON(KEYS.USERS, []).some(u => u.email === sessionEmail);
      },
      logout() {
        sessionStorage.removeItem(KEYS.SESSION);
        sessionStorage.removeItem('qs_session_role');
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
        item._syncPromise = supabaseInsert('leads', item);
        return item;
      },
      async addAsync(lead) {
        const item = this.add(lead);
        await item._syncPromise;
        return item;
      },
      async syncFromSupabase() {
        const cfg = getSupabaseConfig();
        if (!cfg.enabled || !cfg.url || !cfg.anonKey) return false;
        try {
          const base = cfg.url.replace(/\/+$/, '');
          const res = await fetch(`${base}/rest/v1/leads?select=*&order=createdAt.desc`, {
            headers: getSupabaseHeaders(cfg.anonKey)
          });
          if (!res.ok) return false;
          const rows = await res.json();
          if (!Array.isArray(rows)) return false;
          const synced = rows.filter(r => r && r.id).map(r => ({
            id: r.id,
            nome: r.nome || '',
            telefone: r.telefone || '',
            email: r.email || '',
            observacao: r.observacao || '',
            sourceLocation: r.sourceLocation || r.source_location || 'Site Principal',
            status: r.status || 'Novo',
            notes: r.notes || '',
            createdAt: r.createdAt || r.created_at || new Date().toISOString()
          })).sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
          writeJSON(KEYS.LEADS, synced);
          return true;
        } catch {
          return false;
        }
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
        const cfg = getSupabaseConfig();
        if (cfg.enabled && cfg.url && cfg.anonKey) {
          const base = cfg.url.replace(/\/+$/, '');
          fetch(`${base}/rest/v1/leads?id=eq.${encodeURIComponent(id)}`, {
            method: 'DELETE',
            headers: getSupabaseHeaders(cfg.anonKey),
            keepalive: true
          }).catch(() => {});
        }
      },
      removeAll() {
        writeJSON(KEYS.LEADS, []);
        const cfg = getSupabaseConfig();
        if (cfg.enabled && cfg.url && cfg.anonKey) {
          const base = cfg.url.replace(/\/+$/, '');
          fetch(`${base}/rest/v1/leads?id=neq.__none__`, {
            method: 'DELETE',
            headers: getSupabaseHeaders(cfg.anonKey),
            keepalive: true
          }).catch(() => {});
        }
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
        const payload = { ...config, placement: slot === 'footer' ? 'footer' : 'sidebar-right' };
        writeJSON(key, payload);
        supabaseUpsertFormConfig(payload.placement, payload);
      },
      async syncFromSupabase() {
        const cfg = getSupabaseConfig();
        if (!cfg.enabled || !cfg.url || !cfg.anonKey) return false;
        try {
          const base = cfg.url.replace(/\/+$/, '');
          const res = await fetch(`${base}/rest/v1/form_configs?select=id,config`, {
            headers: getSupabaseHeaders(cfg.anonKey)
          });
          if (!res.ok) return false;
          const rows = await res.json();
          if (!Array.isArray(rows) || !rows.length) return false;
          rows.forEach(r => {
            if (r && r.id && r.config) {
              const key = r.id === 'footer' ? 'qs_capture_form_footer' : 'qs_capture_form_config';
              writeJSON(key, r.config);
            }
          });
          return true;
        } catch {
          return false;
        }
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
