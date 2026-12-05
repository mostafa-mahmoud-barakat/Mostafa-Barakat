(function () {
  var FOCUSABLE =
    'a[href], button:not([disabled]), textarea, input, select, [tabindex]:not([tabindex="-1"])';

  function qs(root, sel) {
    return root.querySelector(sel);
  }

  function qsa(root, sel) {
    return Array.prototype.slice.call(root.querySelectorAll(sel));
  }

  function normalize(value) {
    return String(value || '')
      .trim()
      .toLowerCase();
  }

  function isSizeOption(name) {
    return /size|taille|größe|tamanho/i.test(name || '');
  }

  function isColorOption(name) {
    return /color|colour|couleur|farbe|cor/i.test(name || '');
  }

  function money(cents, moneyFormat) {
    var amount = (Number(cents) / 100).toFixed(2);
    if (window.Shopify && typeof window.Shopify.formatMoney === 'function' && moneyFormat) {
      return window.Shopify.formatMoney(cents, moneyFormat);
    }
    if (moneyFormat && moneyFormat.indexOf('{{amount}}') !== -1) {
      return moneyFormat.replace(/\{\{\s*amount\s*\}\}/g, amount);
    }
    if (moneyFormat && moneyFormat.indexOf('{{amount_no_decimals}}') !== -1) {
      return moneyFormat.replace(/\{\{\s*amount_no_decimals\s*\}\}/g, String(Math.round(Number(cents) / 100)));
    }
    return amount;
  }

  function getSelectedOptions(state) {
    var selected = {};
    Object.keys(state.selected).forEach(function (key) {
      selected[key] = state.selected[key];
    });
    return selected;
  }

  function findVariant(product, selected) {
    return product.variants.find(function (variant) {
      return product.options.every(function (optionName, index) {
        var value = selected[optionName];
        if (!value) return false;
        return normalize(variant['option' + (index + 1)]) === normalize(value);
      });
    });
  }

  function optionAvailable(product, optionName, optionValue, selected) {
    var probe = Object.assign({}, selected, {});
    probe[optionName] = optionValue;
    return product.variants.some(function (variant) {
      if (!variant.available) return false;
      return product.options.every(function (name, index) {
        if (!probe[name]) return true;
        return normalize(variant['option' + (index + 1)]) === normalize(probe[name]);
      });
    });
  }

  function GiftPopupController(root) {
    this.root = root;
    this.popup = qs(root, '[data-gift-popup]');
    this.dialog = qs(this.popup, '[data-gift-popup-dialog]');
    this.titleEl = qs(this.popup, '[data-gift-popup-title]');
    this.priceEl = qs(this.popup, '[data-gift-popup-price]');
    this.descEl = qs(this.popup, '[data-gift-popup-description]');
    this.mediaEl = qs(this.popup, '[data-gift-popup-media]');
    this.optionsEl = qs(this.popup, '[data-gift-popup-options]');
    this.statusEl = qs(this.popup, '[data-gift-popup-status]');
    this.submitBtn = qs(this.popup, '[data-gift-popup-submit]');
    this.closeButtons = qsa(this.popup, '[data-gift-popup-close]');
    this.moneyFormat = root.dataset.moneyFormat || '{{amount}}';
    this.jacketProduct = null;
    this.jacketVariantId = null;
    this.state = null;
    this.lastFocus = null;
    this.isSubmitting = false;

    var jacketNode = qs(root, '[data-gift-jacket-json]');
    if (jacketNode) {
      try {
        this.jacketProduct = JSON.parse(jacketNode.textContent);
      } catch (e) {
        this.jacketProduct = null;
      }
    }

    if (this.jacketProduct) {
      this.jacketVariantId = this.resolveJacketVariantId(this.jacketProduct);
    }

    this.bindGlobal();
  }

  GiftPopupController.prototype.resolveJacketVariantId = function (product) {
    var colorIndex = -1;
    var sizeIndex = -1;
    product.options.forEach(function (name, index) {
      if (isColorOption(name)) colorIndex = index;
      if (isSizeOption(name)) sizeIndex = index;
    });

    var match = product.variants.find(function (variant) {
      if (!variant.available) return false;
      var colorOk = true;
      var sizeOk = true;
      if (colorIndex > -1) {
        colorOk = normalize(variant['option' + (colorIndex + 1)]) === 'black';
      }
      if (sizeIndex > -1) {
        var size = normalize(variant['option' + (sizeIndex + 1)]);
        sizeOk = size === 'm' || size === 'medium';
      }
      return colorOk && sizeOk;
    });

    return match ? match.id : null;
  };

  GiftPopupController.prototype.bindGlobal = function () {
    var self = this;

    qsa(this.root, '[data-gift-hotspot]').forEach(function (button) {
      button.addEventListener('click', function () {
        var item = button.closest('[data-gift-product]');
        if (!item) return;
        var sourceId = item.getAttribute('data-product-source');
        var source = sourceId ? document.getElementById(sourceId) : null;
        if (!source) return;
        try {
          self.open(JSON.parse(source.textContent), button);
        } catch (err) {
          self.setStatus('Unable to open product details.', 'error');
        }
      });
    });

    this.closeButtons.forEach(function (btn) {
      btn.addEventListener('click', function () {
        self.close();
      });
    });

    this.popup.addEventListener('keydown', function (event) {
      if (event.key === 'Escape') {
        event.preventDefault();
        self.close();
      }
      if (event.key === 'Tab') {
        self.trapFocus(event);
      }
    });

    this.submitBtn.addEventListener('click', function () {
      self.addToCart();
    });
  };

  GiftPopupController.prototype.open = function (product, trigger) {
    this.lastFocus = trigger || document.activeElement;
    this.state = {
      product: product,
      selected: {},
      sizeOpen: false
    };

    var first = product.variants.find(function (v) {
      return v.available;
    }) || product.variants[0];

    product.options.forEach(function (optionName, index) {
      this.state.selected[optionName] = first ? first['option' + (index + 1)] : product.options[index];
    }, this);

    this.titleEl.textContent = product.title;
    this.descEl.textContent = product.description || '';
    this.renderMedia(first);
    this.renderOptions();
    this.syncVariantUI();
    this.setStatus('', '');

    this.popup.hidden = false;
    document.body.classList.add('gift-popup-open');
    this.closeButtons[0] && this.closeButtons[0].focus();
  };

  GiftPopupController.prototype.close = function () {
    if (this.popup.hidden) return;
    this.popup.hidden = true;
    document.body.classList.remove('gift-popup-open');
    this.setStatus('', '');
    if (this.lastFocus && typeof this.lastFocus.focus === 'function') {
      this.lastFocus.focus();
    }
  };

  GiftPopupController.prototype.trapFocus = function (event) {
    var focusables = qsa(this.dialog, FOCUSABLE).filter(function (el) {
      return el.offsetParent !== null || el === document.activeElement;
    });
    if (!focusables.length) return;
    var first = focusables[0];
    var last = focusables[focusables.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };

  GiftPopupController.prototype.renderMedia = function (variant) {
    var image = null;
    if (variant && variant.featured_image) {
      image = variant.featured_image;
    } else if (this.state.product.featured_image) {
      image = this.state.product.featured_image;
    }

    if (!image) {
      this.mediaEl.innerHTML = '';
      return;
    }

    var src = typeof image === 'string' ? image : image.src;
    var alt = this.state.product.title;
    this.mediaEl.innerHTML =
      '<img src="' +
      src +
      '" alt="' +
      alt.replace(/"/g, '&quot;') +
      '" width="120" height="140" loading="lazy">';
  };

  GiftPopupController.prototype.renderOptions = function () {
    var self = this;
    var product = this.state.product;
    this.optionsEl.innerHTML = '';

    var ordered = product.options.slice().sort(function (a, b) {
      var score = function (name) {
        if (isColorOption(name)) return 0;
        if (isSizeOption(name)) return 1;
        return 2;
      };
      return score(a) - score(b);
    });

    ordered.forEach(function (optionName) {
      var values = product.options_with_values
        ? (product.options_with_values.find(function (o) {
            return o.name === optionName;
          }) || {}).values
        : null;

      if (!values) {
        var index = product.options.indexOf(optionName);
        var map = {};
        values = [];
        product.variants.forEach(function (variant) {
          var value = variant['option' + (index + 1)];
          if (value && !map[value]) {
            map[value] = true;
            values.push(value);
          }
        });
      }

      var wrap = document.createElement('div');
      wrap.className = 'gift-popup__option';
      wrap.dataset.optionName = optionName;

      var label = document.createElement('p');
      label.className = 'gift-popup__option-label';
      label.textContent = optionName;
      wrap.appendChild(label);

      if (isColorOption(optionName)) {
        wrap.appendChild(self.buildColorControl(optionName, values));
      } else if (isSizeOption(optionName)) {
        wrap.appendChild(self.buildSizeControl(optionName, values));
      } else {
        wrap.appendChild(self.buildColorControl(optionName, values));
      }

      self.optionsEl.appendChild(wrap);
    });
  };

  GiftPopupController.prototype.buildColorControl = function (optionName, values) {
    var self = this;
    var group = document.createElement('div');
    group.className = 'gift-popup__swatches';
    group.setAttribute('role', 'radiogroup');
    group.setAttribute('aria-label', optionName);

    values.forEach(function (value) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'gift-popup__swatch';
      btn.setAttribute('role', 'radio');
      btn.dataset.optionName = optionName;
      btn.dataset.optionValue = value;

      var chip = document.createElement('span');
      chip.className = 'gift-popup__swatch-chip';
      chip.dataset.swatch = value;
      chip.setAttribute('aria-hidden', 'true');

      var text = document.createElement('span');
      text.textContent = value;

      btn.appendChild(chip);
      btn.appendChild(text);

      btn.addEventListener('click', function () {
        if (btn.classList.contains('is-unavailable')) return;
        self.state.selected[optionName] = value;
        self.syncVariantUI();
      });

      group.appendChild(btn);
    });

    return group;
  };

  GiftPopupController.prototype.buildSizeControl = function (optionName, values) {
    var self = this;
    var wrap = document.createElement('div');
    wrap.className = 'gift-popup__size';
    wrap.dataset.optionName = optionName;

    var trigger = document.createElement('button');
    trigger.type = 'button';
    trigger.className = 'gift-popup__size-trigger';
    trigger.setAttribute('aria-haspopup', 'listbox');
    trigger.setAttribute('aria-expanded', 'false');
    trigger.innerHTML =
      '<span class="gift-popup__size-value is-placeholder" data-size-value></span>' +
      '<span class="gift-popup__size-chevron" aria-hidden="true">' +
      '<svg viewBox="0 0 12 8" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M1 1.5L6 6.5L11 1.5" stroke="currentColor" stroke-width="1.2"/></svg>' +
      '</span>';

    var menu = document.createElement('div');
    menu.className = 'gift-popup__size-menu';
    menu.setAttribute('role', 'listbox');
    menu.hidden = true;

    values.forEach(function (value) {
      var optionBtn = document.createElement('button');
      optionBtn.type = 'button';
      optionBtn.className = 'gift-popup__size-option';
      optionBtn.setAttribute('role', 'option');
      optionBtn.dataset.optionValue = value;
      optionBtn.textContent = value;
      optionBtn.addEventListener('click', function () {
        if (optionBtn.classList.contains('is-unavailable')) return;
        self.state.selected[optionName] = value;
        self.state.sizeOpen = false;
        self.syncVariantUI();
      });
      menu.appendChild(optionBtn);
    });

    trigger.addEventListener('click', function () {
      self.state.sizeOpen = !self.state.sizeOpen;
      self.syncVariantUI();
    });

    wrap.appendChild(trigger);
    wrap.appendChild(menu);
    return wrap;
  };

  GiftPopupController.prototype.syncVariantUI = function () {
    var self = this;
    var product = this.state.product;
    var selected = getSelectedOptions(this.state);
    var variant = findVariant(product, selected);

    qsa(this.optionsEl, '.gift-popup__swatch').forEach(function (btn) {
      var optionName = btn.dataset.optionName;
      var optionValue = btn.dataset.optionValue;
      var isSelected = normalize(selected[optionName]) === normalize(optionValue);
      var available = optionAvailable(product, optionName, optionValue, selected);
      btn.classList.toggle('is-selected', isSelected);
      btn.classList.toggle('is-unavailable', !available);
      btn.setAttribute('aria-checked', isSelected ? 'true' : 'false');
      btn.disabled = !available && !isSelected;
    });

    qsa(this.optionsEl, '.gift-popup__size').forEach(function (sizeWrap) {
      var optionName = sizeWrap.dataset.optionName;
      var valueEl = qs(sizeWrap, '[data-size-value]');
      var menu = qs(sizeWrap, '.gift-popup__size-menu');
      var trigger = qs(sizeWrap, '.gift-popup__size-trigger');
      var current = selected[optionName];

      if (current) {
        valueEl.textContent = current;
        valueEl.classList.remove('is-placeholder');
      } else {
        valueEl.textContent = (window.giftGuideStrings && window.giftGuideStrings.chooseSize) || 'Choose your size';
        valueEl.classList.add('is-placeholder');
      }

      sizeWrap.classList.toggle('is-open', !!self.state.sizeOpen);
      menu.hidden = !self.state.sizeOpen;
      trigger.setAttribute('aria-expanded', self.state.sizeOpen ? 'true' : 'false');

      qsa(sizeWrap, '.gift-popup__size-option').forEach(function (optionBtn) {
        var optionValue = optionBtn.dataset.optionValue;
        var isSelected = normalize(current) === normalize(optionValue);
        var available = optionAvailable(product, optionName, optionValue, selected);
        optionBtn.classList.toggle('is-selected', isSelected);
        optionBtn.classList.toggle('is-unavailable', !available);
        optionBtn.setAttribute('aria-selected', isSelected ? 'true' : 'false');
        optionBtn.disabled = !available && !isSelected;
      });
    });

    if (variant) {
      this.renderMedia(variant);
      this.priceEl.textContent = money(variant.price, this.moneyFormat);
      var canAdd = !!variant.available;
      this.submitBtn.disabled = !canAdd || this.isSubmitting;
      this.submitBtn.textContent = '';
      var label = document.createElement('span');
      label.textContent = canAdd
        ? (window.giftGuideStrings && window.giftGuideStrings.addToCart) || 'Add to cart'
        : (window.giftGuideStrings && window.giftGuideStrings.soldOut) || 'Sold out';
      this.submitBtn.appendChild(label);
      var arrow = document.createElement('img');
      arrow.src = this.root.dataset.arrowAsset || '';
      arrow.alt = '';
      arrow.width = 34;
      arrow.height = 12;
      if (arrow.src) this.submitBtn.appendChild(arrow);
      this.state.currentVariant = variant;
    } else {
      this.priceEl.textContent = '';
      this.submitBtn.disabled = true;
      this.submitBtn.textContent =
        (window.giftGuideStrings && window.giftGuideStrings.unavailable) || 'Unavailable';
      this.state.currentVariant = null;
    }
  };

  GiftPopupController.prototype.setStatus = function (message, type) {
    this.statusEl.textContent = message || '';
    this.statusEl.classList.remove('is-success', 'is-info');
    if (type === 'success') this.statusEl.classList.add('is-success');
    if (type === 'info') this.statusEl.classList.add('is-info');
  };

  GiftPopupController.prototype.shouldAddJacket = function (variant, product) {
    if (!variant || !this.jacketVariantId) return false;
    if (String(variant.id) === String(this.jacketVariantId)) return false;
    if (this.jacketProduct && String(product.id) === String(this.jacketProduct.id)) return false;

    var colorValue = null;
    var sizeValue = null;
    product.options.forEach(function (name, index) {
      var value = variant['option' + (index + 1)];
      if (isColorOption(name)) colorValue = value;
      if (isSizeOption(name)) sizeValue = value;
    });

    var isBlack = normalize(colorValue) === 'black';
    var isMedium = normalize(sizeValue) === 'm' || normalize(sizeValue) === 'medium';
    return isBlack && isMedium;
  };

  GiftPopupController.prototype.addToCart = function () {
    var self = this;
    if (this.isSubmitting) return;
    var variant = this.state && this.state.currentVariant;
    if (!variant || !variant.available) {
      this.setStatus(
        (window.giftGuideStrings && window.giftGuideStrings.unavailable) || 'Unavailable',
        'error'
      );
      return;
    }

    var items = [{ id: variant.id, quantity: 1 }];
    var jacketAdded = false;
    if (this.shouldAddJacket(variant, this.state.product)) {
      items.push({ id: this.jacketVariantId, quantity: 1 });
      jacketAdded = true;
    }

    var endpoint = (window.routes && window.routes.cart_add_url) || '/cart/add';
    if (endpoint.indexOf('.js') === -1) endpoint += '.js';

    this.isSubmitting = true;
    this.submitBtn.classList.add('is-loading');
    this.submitBtn.disabled = true;
    this.setStatus('Adding to cart…', 'info');

    fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json'
      },
      body: JSON.stringify({ items: items })
    })
      .then(function (response) {
        return response.json().then(function (data) {
          return { ok: response.ok, data: data, status: response.status };
        });
      })
      .then(function (result) {
        if (!result.ok) {
          var message =
            (result.data && (result.data.description || result.data.message)) ||
            (window.giftGuideStrings && window.giftGuideStrings.cartError) ||
            'Unable to add to cart. Please try again.';
          throw new Error(message);
        }

        var success =
          (window.giftGuideStrings && window.giftGuideStrings.addedToCart) || 'Added to cart';
        if (jacketAdded) {
          success +=
            '. ' +
            ((window.giftGuideStrings && window.giftGuideStrings.jacketAdded) ||
              'Soft Winter Jacket also added');
        }
        self.setStatus(success, 'success');

        document.dispatchEvent(
          new CustomEvent('gift-guide:cart:added', {
            detail: { items: items, response: result.data }
          })
        );
      })
      .catch(function (error) {
        self.setStatus(error.message || 'Unable to add to cart. Please try again.', 'error');
      })
      .finally(function () {
        self.isSubmitting = false;
        self.submitBtn.classList.remove('is-loading');
        self.syncVariantUI();
      });
  };

  function enrichProductJson(raw) {
    if (!raw.options_with_values) {
      raw.options_with_values = raw.options.map(function (name, index) {
        var values = [];
        var map = {};
        raw.variants.forEach(function (variant) {
          var value = variant['option' + (index + 1)];
          if (value && !map[value]) {
            map[value] = true;
            values.push(value);
          }
        });
        return { name: name, values: values };
      });
    }
    return raw;
  }

  function initGrid(root) {
    if (!root || root.dataset.giftGridReady === 'true') return;
    root.dataset.giftGridReady = 'true';

    qsa(root, '[data-gift-product]').forEach(function (item) {
      var sourceId = item.getAttribute('data-product-source');
      var source = sourceId ? document.getElementById(sourceId) : null;
      if (!source) return;
      try {
        var product = enrichProductJson(JSON.parse(source.textContent));
        source.textContent = JSON.stringify(product);
      } catch (e) {}
    });

    new GiftPopupController(root);
  }

  function initAll() {
    qsa(document, '[data-gift-grid]').forEach(initGrid);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initAll);
  } else {
    initAll();
  }

  document.addEventListener('shopify:section:load', function (event) {
    var section = event.target.querySelector('[data-gift-grid]');
    if (section) {
      section.dataset.giftGridReady = 'false';
      initGrid(section);
    }
  });
})();
