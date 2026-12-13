/* Painel do dono do Aura Player.
 * Login via Supabase Auth (REST) e chamadas RPC. A autorização de verdade
 * é no servidor: as funções admin_* conferem a tabela public.admins
 * (supabase/003_admin_painel.sql). A chave em config.js é a publishable. */
(function () {
  'use strict';
  var cfg = window.AURA_CONFIG || {};
  var core = window.AuraAdminCore;
  var base = String(cfg.SUPABASE_URL || '').replace(/\/+$/, '');
  var session = null;
  try { session = JSON.parse(sessionStorage.getItem('aura-admin-session') || 'null'); } catch (e) { session = null; }

  function $(id) { return document.getElementById(id); }
  function msg(id, text, kind) {
    var el = $(id);
    el.textContent = text || '';
    el.className = 'msg' + (kind ? ' ' + kind : '');
  }
  function esc(s) {
    return String(s === null || s === undefined ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function api(path, options) {
    options = options || {};
    var headers = {'apikey': cfg.SUPABASE_ANON_KEY, 'Content-Type': 'application/json'};
    if (options.auth && session && session.access_token) {
      headers['Authorization'] = 'Bearer ' + session.access_token;
    }
    return fetch(base + path, {
      method: options.method || 'GET',
      headers: headers,
      body: options.body ? JSON.stringify(options.body) : undefined
    }).then(function (res) {
      return res.text().then(function (text) {
        var data = null;
        try { data = text ? JSON.parse(text) : null; } catch (e) { data = null; }
        if (!res.ok) {
          var err = new Error((data && (data.message || data.msg || data.error_description || data.error)) || ('Erro ' + res.status));
          err.status = res.status;
          err.data = data;
          throw err;
        }
        return data;
      });
    });
  }
  function rpc(name, args) {
    return api('/rest/v1/rpc/' + name, {method: 'POST', auth: true, body: args || {}});
  }

  function friendlyError(err) {
    var m = String((err && err.message) || err || '');
    if (/invalid login credentials/i.test(m)) return 'E-mail ou senha incorretos.';
    if (/email not confirmed/i.test(m)) return 'Confirme o e-mail da sua conta Aura antes de entrar.';
    if (/not admin/i.test(m)) return 'Esta conta não é administradora do painel.';
    if (/customer not found/i.test(m)) return 'Não encontrei conta Aura com esse e-mail. Peça para o cliente criar a conta no app primeiro e confira o e-mail digitado.';
    if (/not authenticated|jwt|token/i.test(m) || (err && err.status === 401)) return 'Sua sessão expirou. Entre novamente.';
    if (/failed to fetch|network/i.test(m)) return 'Sem conexão com o servidor. Verifique sua internet e tente de novo.';
    return 'Algo deu errado: ' + m;
  }

  function saveSession(s) {
    session = s;
    try {
      if (s) sessionStorage.setItem('aura-admin-session', JSON.stringify(s));
      else sessionStorage.removeItem('aura-admin-session');
    } catch (e) { /* sessionStorage indisponível: segue só em memória */ }
  }

  function showPanel() {
    $('login-box').classList.add('hidden');
    $('panel').classList.remove('hidden');
    $('who').textContent = (session && session.user && session.user.email) || '';
    loadCustomers();
  }
  function showLogin(text, kind) {
    $('panel').classList.add('hidden');
    $('login-box').classList.remove('hidden');
    if (text) msg('login-msg', text, kind);
  }

  function checkAdmin() {
    return rpc('is_admin', {}).then(function (ok) {
      if (ok !== true) {
        var err = new Error('not admin');
        throw err;
      }
    });
  }

  $('login-form').addEventListener('submit', function (ev) {
    ev.preventDefault();
    var btn = $('login-btn');
    btn.disabled = true;
    msg('login-msg', 'Entrando…');
    api('/auth/v1/token?grant_type=password', {
      method: 'POST',
      body: {email: $('login-email').value.trim(), password: $('login-pass').value}
    }).then(function (data) {
      saveSession(data);
      return checkAdmin();
    }).then(function () {
      msg('login-msg', '');
      showPanel();
    }).catch(function (err) {
      saveSession(null);
      msg('login-msg', friendlyError(err), 'error');
    }).then(function () { btn.disabled = false; });
  });

  /* Cadastro da conta Aura. Criar conta NÃO libera o painel: depois do
     cadastro, a checagem de admin no servidor continua valendo. */
  $('signup-form').addEventListener('submit', function (ev) {
    ev.preventDefault();
    var email = $('signup-email').value.trim();
    var pass = $('signup-pass').value;
    if (pass.length < 6) {
      msg('signup-msg', 'Senha curta. Use pelo menos 6 caracteres.', 'error');
      return;
    }
    if (pass !== $('signup-pass2').value) {
      msg('signup-msg', 'As senhas não conferem. Digite a mesma senha nos dois campos.', 'error');
      return;
    }
    var btn = $('signup-btn');
    btn.disabled = true;
    msg('signup-msg', 'Criando sua conta…');
    api('/auth/v1/signup', {
      method: 'POST',
      body: {email: email, password: pass}
    }).then(function (data) {
      var outcome = core.signupOutcome(data);
      if (outcome === 'ja-cadastrado') {
        msg('signup-msg', 'Este e-mail já tem conta Aura. Use o formulário de entrar acima.', 'error');
        return null;
      }
      if (outcome === 'confirmar-email') {
        msg('signup-msg', 'Conta criada! Enviamos um e-mail de confirmação para ' + email +
          '. Confirme pelo link do e-mail e depois entre pelo formulário acima. ' +
          'Lembrando: o painel só abre para o administrador liberado no banco.', 'ok');
        return null;
      }
      /* Conta criada e já logada: só abre o painel se for admin. */
      saveSession(data);
      return checkAdmin().then(function () {
        msg('signup-msg', '');
        showPanel();
      }).catch(function () {
        saveSession(null);
        msg('signup-msg', 'Conta criada e você já está logado, mas esta conta ainda não é ' +
          'administradora do painel. O acesso só abre depois da liberação no banco de dados.', 'ok');
      });
    }).catch(function (err) {
      msg('signup-msg', core.signupErrorMessage(err), 'error');
    }).then(function () { btn.disabled = false; });
  });

  $('logout-btn').addEventListener('click', function () {
    saveSession(null);
    showLogin('Você saiu do painel.');
  });

  function renderCustomers(list) {
    var tbody = $('customers');
    var now = Date.now();
    tbody.innerHTML = '';
    $('empty').classList.toggle('hidden', list.length > 0);
    list.forEach(function (c) {
      var st = core.customerStatus(c, now);
      var days = core.daysRemaining(c.expires_at, now);
      var tr = document.createElement('tr');
      if (st.key === 'vencendo' || st.key === 'vencido' || st.key === 'cancelado') tr.className = st.key;

      var venc = '—';
      if (c.expires_at) {
        venc = core.formatDate(c.expires_at);
        if (c.premium_active && days !== null) venc += ' (' + days + (days === 1 ? ' dia' : ' dias') + ')';
        else if (days !== null && days < 0) venc += ' (venceu há ' + Math.abs(days) + (days === -1 ? ' dia' : ' dias') + ')';
      } else if (c.premium_active) {
        venc = 'Sem vencimento';
      }
      var pay = '—';
      if (c.last_payment_at) {
        pay = core.formatDate(c.last_payment_at);
        if (c.last_payment_amount !== null && c.last_payment_amount !== undefined) {
          pay += ' · ' + core.formatBRL(c.last_payment_amount);
        }
        if (c.last_payment_note) pay += '<br><span class="muted">' + esc(c.last_payment_note) + '</span>';
      }

      tr.innerHTML =
        '<td><b>' + esc(c.email) + '</b>' + (c.is_admin ? ' <span class="badge premium">admin</span>' : '') +
          '<br><span class="muted">Conta desde ' + core.formatDate(c.user_created_at) + '</span></td>' +
        '<td><span class="badge ' + st.key + '">' + esc(st.label) + '</span></td>' +
        '<td>' + esc(venc) + '</td>' +
        '<td>' + pay + '</td>' +
        '<td><div class="actions">' +
          '<button type="button" data-act="grant">+12 meses</button>' +
          (c.premium_active ? '<button type="button" class="danger" data-act="cancel">Cancelar Premium</button>' : '') +
        '</div></td>';

      tr.querySelector('[data-act="grant"]').addEventListener('click', function () {
        $('grant-email').value = c.email;
        $('grant-amount').focus();
        window.scrollTo(0, 0);
        msg('grant-msg', 'Confira o valor/observação e clique em “Ativar Premium por 12 meses”.');
      });
      var cancelBtn = tr.querySelector('[data-act="cancel"]');
      if (cancelBtn) cancelBtn.addEventListener('click', function () {
        if (!window.confirm('Cancelar o Premium de ' + c.email + '? Ele volta ao plano Local. Os dados sincronizados não são apagados.')) return;
        cancelBtn.disabled = true;
        rpc('admin_cancel_premium', {p_email: c.email}).then(function () {
          msg('list-msg', 'Premium de ' + c.email + ' cancelado.', 'ok');
          loadCustomers();
        }).catch(function (err) {
          cancelBtn.disabled = false;
          handleErr(err, 'list-msg');
        });
      });
      tbody.appendChild(tr);
    });
  }

  function handleErr(err, msgId) {
    if (err && (err.status === 401 || /not authenticated|jwt/i.test(String(err.message || '')))) {
      saveSession(null);
      showLogin('Sua sessão expirou. Entre novamente.', 'error');
      return;
    }
    msg(msgId, friendlyError(err), 'error');
  }

  var searchTimer = null;
  function loadCustomers() {
    msg('list-msg', 'Carregando clientes…');
    rpc('admin_list_customers', {p_search: $('search').value.trim() || null})
      .then(function (list) {
        msg('list-msg', '');
        renderCustomers(Array.isArray(list) ? list : []);
      })
      .catch(function (err) { handleErr(err, 'list-msg'); });
  }
  $('refresh-btn').addEventListener('click', loadCustomers);
  $('search').addEventListener('input', function () {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(loadCustomers, 350);
  });

  $('grant-form').addEventListener('submit', function (ev) {
    ev.preventDefault();
    var email = $('grant-email').value.trim();
    var amountText = $('grant-amount').value.trim();
    var amount = amountText ? core.parseAmount(amountText) : null;
    if (amountText && amount === null) {
      msg('grant-msg', 'Valor inválido. Use por exemplo 49,90 ou deixe em branco.', 'error');
      return;
    }
    var btn = $('grant-btn');
    btn.disabled = true;
    msg('grant-msg', 'Ativando Premium…');
    rpc('admin_grant_premium', {
      p_email: email,
      p_months: 12,
      p_amount: amount,
      p_note: $('grant-note').value.trim() || null
    }).then(function (res) {
      var until = res && res.expires_at ? core.formatDate(res.expires_at) : 'sem vencimento';
      msg('grant-msg', 'Premium de ' + email + ' ativo até ' + until + '.', 'ok');
      $('grant-amount').value = '';
      $('grant-note').value = '';
      loadCustomers();
    }).catch(function (err) {
      handleErr(err, 'grant-msg');
    }).then(function () { btn.disabled = false; });
  });


  $('code-form').addEventListener('submit', function (ev) {
    ev.preventDefault();
    var btn = $('code-btn');
    btn.disabled = true;
    msg('code-msg', 'Gerando código…');
    rpc('admin_generate_activation_code', {
      p_duration_days: 365,
      p_code_expires_days: 90,
      p_note: $('code-note').value.trim() || null
    }).then(function (res) {
      msg('code-msg', 'Código (copie agora, ele não aparece de novo): ' + res.code +
        ' — vale Premium por 12 meses, uso único, resgatar em até 90 dias.', 'ok');
      $('code-note').value = '';
    }).catch(function (err) {
      handleErr(err, 'code-msg');
    }).then(function () { btn.disabled = false; });
  });

  /* Se já havia sessão nesta aba, confirma no servidor antes de abrir. */
  if (session && session.access_token) {
    checkAdmin().then(showPanel).catch(function () {
      saveSession(null);
      showLogin();
    });
  }
})();
