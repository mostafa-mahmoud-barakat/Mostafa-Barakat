(function () {
  function initBanner(root) {
    if (!root || root.dataset.giftBannerReady === 'true') return;
    root.dataset.giftBannerReady = 'true';

    var toggle = root.querySelector('[data-gift-menu-toggle]');
    var nav = root.querySelector('[data-gift-mobile-nav]');
    if (!toggle || !nav) return;

    function setOpen(isOpen) {
      nav.classList.toggle('is-open', isOpen);
      toggle.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
      nav.hidden = !isOpen;
    }

    setOpen(false);

    toggle.addEventListener('click', function () {
      setOpen(!nav.classList.contains('is-open'));
    });

    document.addEventListener('click', function (event) {
      if (!root.contains(event.target) && nav.classList.contains('is-open')) {
        setOpen(false);
      }
    });

    document.addEventListener('keydown', function (event) {
      if (event.key === 'Escape' && nav.classList.contains('is-open')) {
        setOpen(false);
        toggle.focus();
      }
    });
  }

  function initAll() {
    document.querySelectorAll('[data-gift-banner]').forEach(initBanner);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initAll);
  } else {
    initAll();
  }

  document.addEventListener('shopify:section:load', function (event) {
    var section = event.target.querySelector('[data-gift-banner]');
    if (section) initBanner(section);
  });
})();
