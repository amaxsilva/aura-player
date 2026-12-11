/* Funções puras do painel (status/datas), testáveis em Node e no navegador. */
(function (root) {
  'use strict';

  function toMs(v) {
    if (v === null || v === undefined || v === '') return null;
    var t = typeof v === 'number' ? v : Date.parse(v);
    return isNaN(t) ? null : t;
  }

  /* Dias inteiros restantes até o vencimento (negativo = já venceu).
     null quando não há data de vencimento. */
  function daysRemaining(expiresAt, nowMs) {
    var exp = toMs(expiresAt);
    if (exp === null) return null;
    var now = typeof nowMs === 'number' ? nowMs : Date.now();
    return Math.ceil((exp - now) / 86400000);
  }

  /* Situação do cliente para exibição no painel.
     customer: {premium_active, sub_status, expires_at}
     Retorna {key, label}: premium | vencendo | vencido | cancelado | local */
  function customerStatus(customer, nowMs) {
    var c = customer || {};
    var now = typeof nowMs === 'number' ? nowMs : Date.now();
    var exp = toMs(c.expires_at);
    if (c.premium_active) {
      if (exp === null) return {key: 'premium', label: 'Premium (sem vencimento)'};
      var days = daysRemaining(exp, now);
      if (days <= 30) return {key: 'vencendo', label: 'Premium vencendo'};
      return {key: 'premium', label: 'Premium ativo'};
    }
    if (c.sub_status === 'canceled') return {key: 'cancelado', label: 'Premium cancelado'};
    if (exp !== null && exp <= now) return {key: 'vencido', label: 'Premium vencido'};
    if (c.sub_status === 'expired') return {key: 'vencido', label: 'Premium vencido'};
    return {key: 'local', label: 'Local (grátis)'};
  }

  function formatDate(v) {
    var t = toMs(v);
    if (t === null) return '—';
    var d = new Date(t);
    function p(n) { return (n < 10 ? '0' : '') + n; }
    return p(d.getDate()) + '/' + p(d.getMonth() + 1) + '/' + d.getFullYear();
  }

  function formatBRL(v) {
    if (v === null || v === undefined || v === '') return '—';
    var n = Number(v);
    if (isNaN(n)) return '—';
    return 'R$ ' + n.toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  }

  /* Aceita "49,90", "49.90", "R$ 49,90" ou vazio. Retorna número ou null. */
  function parseAmount(text) {
    var s = String(text === null || text === undefined ? '' : text).replace(/[R$\s]/g, '');
    if (s.indexOf(',') >= 0) s = s.replace(/\./g, '').replace(',', '.');
    if (!s) return null;
    var n = Number(s);
    return isNaN(n) || n < 0 ? null : Math.round(n * 100) / 100;
  }

  /* Resultado do cadastro (POST /auth/v1/signup do Supabase):
     'logada'          — conta criada e sessão já aberta (access_token);
     'confirmar-email' — conta criada, falta confirmar pelo e-mail;
     'ja-cadastrado'   — e-mail já tinha conta (o Supabase, com confirmação
                         por e-mail ligada, devolve um usuário sem
                         identities em vez de erro, para não vazar quais
                         e-mails existem). */
  function signupOutcome(data) {
    var d = data || {};
    var user = d.user || (d.id ? d : null);
    if (user && Array.isArray(user.identities) && user.identities.length === 0) {
      return 'ja-cadastrado';
    }
    if (d.access_token && user) return 'logada';
    return 'confirmar-email';
  }

  /* Mensagem em português para erro do cadastro. */
  function signupErrorMessage(err) {
    var m = String((err && err.message) || err || '');
    if (/already registered|already exists|user already/i.test(m)) {
      return 'Este e-mail já tem conta Aura. Use o formulário de entrar acima.';
    }
    if (/password.*(short|weak|least|characters)|weak password/i.test(m)) {
      return 'Senha curta ou fraca. Use pelo menos 6 caracteres, de preferência misturando letras e números.';
    }
    if (/invalid.*email|email.*invalid/i.test(m)) {
      return 'E-mail inválido. Confira o endereço digitado.';
    }
    if (/rate limit|too many/i.test(m)) {
      return 'Muitas tentativas em pouco tempo. Aguarde alguns minutos e tente de novo.';
    }
    if (/failed to fetch|network/i.test(m)) {
      return 'Sem conexão com o servidor. Verifique sua internet e tente de novo.';
    }
    return 'Não foi possível criar a conta agora. Tente de novo em instantes.';
  }

  var api = {
    signupOutcome: signupOutcome,
    signupErrorMessage: signupErrorMessage,
    daysRemaining: daysRemaining,
    customerStatus: customerStatus,
    formatDate: formatDate,
    formatBRL: formatBRL,
    parseAmount: parseAmount
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.AuraAdminCore = api;
})(typeof window !== 'undefined' ? window : this);
