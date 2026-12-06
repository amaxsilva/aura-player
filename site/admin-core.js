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

  var api = {
    daysRemaining: daysRemaining,
    customerStatus: customerStatus,
    formatDate: formatDate,
    formatBRL: formatBRL,
    parseAmount: parseAmount
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.AuraAdminCore = api;
})(typeof window !== 'undefined' ? window : this);
