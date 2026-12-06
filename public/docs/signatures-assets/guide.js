(function () {
  var KEY = 'imago:lang';
  var buttons = document.querySelectorAll('.lang button');
  function set(lang) {
    document.documentElement.lang = lang === 'en' ? 'en' : 'fr-CA';
    document.title = lang === 'en' ? 'E-mail signatures — user guide · AKAB' : 'Signatures de courriel — guide d’utilisation · AKAB';
    buttons.forEach(function (b) { b.setAttribute('aria-pressed', String(b.dataset.lang === lang)); });
    try { localStorage.setItem(KEY, lang); } catch (e) { /* storage unavailable */ }
  }
  buttons.forEach(function (b) { b.addEventListener('click', function () { set(b.dataset.lang); }); });
  var saved = null;
  try { saved = localStorage.getItem(KEY); } catch (e) { /* storage unavailable */ }
  set(saved === 'en' || (!saved && /^en/i.test(navigator.language)) ? 'en' : 'fr');
})();
