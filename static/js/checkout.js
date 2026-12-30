/* 주문서: 장바구니 견적 → 주문 생성(재고 선점) → 페이앱 가상계좌 / 카드결제 */
(function () {
  'use strict';
  var S = window.GMShop, GM = window.GM;
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var placeBtn = $('[data-place-order]');
  var quote = null, busy = false;
  var couponChoice = 0; // 0 = 사용 안 함, 고객이 직접 고른다

  function delivery() { return ($('input[name="delivery"]:checked') || {}).value || 'direct'; }
  function payment() { return ($('input[name="payment"]:checked') || {}).value || ''; }
  function includeKept() { var el = $('[name="includeKept"]'); return !!(el && el.checked && delivery() === 'direct'); }
  function mergeOption() { var el = $('input[name="mergeOrderId"]:checked'); return el && delivery() === 'direct' && parseInt(el.value, 10) > 0 ? el : null; }
  function mergeOrderId() { var el = mergeOption(); return el ? parseInt(el.value, 10) : 0; }
  var ADDR_KEYS = ['name', 'phone', 'zipcode', 'address1', 'address2'];
  var addrOriginal = {}, addrReadOnly = {};
  ADDR_KEYS.forEach(function (k) {
    var i = $('[name="' + k + '"]');
    addrOriginal[k] = i ? i.value : '';
    addrReadOnly[k] = i ? i.readOnly : false;
  });
  var saveAddress = $('[name="saveAddress"]');
  var saveAddressChoice = saveAddress ? saveAddress.checked : false;
  var mergeWasActive = false;
  function pointUse() { var el = $('[data-point-input]'); return el ? parseInt(el.value.replace(/[^0-9]/g, ''), 10) || 0 : 0; }
  function cashReceipt() {
    var type = ($('input[name="cashReceiptType"]:checked') || {}).value || 'none';
    return { type: type, value: type === 'none' ? '' : val('cashReceiptValue') };
  }

  function isCash() { var p = payment(); return p === 'vbank' || p === 'bank'; }
  function syncCashReceipt() {
    var box = $('[data-cash-receipt]');
    var type = ($('input[name="cashReceiptType"]:checked') || {}).value || 'none';
    var value = $('[data-cash-receipt-value]', box);
    if (box) box.hidden = !isCash();
    if (value) value.hidden = !isCash() || type === 'none';
    var depositor = $('[name="depositorName"]');
    if (depositor) depositor.required = payment() === 'bank';
    var mail = $('[data-card-email]');
    if (mail) {
      mail.hidden = payment() !== 'card';
      $('input', mail).required = payment() === 'card';
    }
  }

  // 2026-12-26 상품마다 픽 고르기: 셀러픽 · 개인픽 · 이름 지정(○○픽)
  var PICKS = [['', '선택 안 함'], ['seller', '셀러픽'], ['self', '개인픽'], ['name', '이름 지정']];
  function pickHtml(l) {
    var key = l.productId + ':' + (l.packageType || 'standard'), type = l.pickType || '';
    return '<div class="pick"><label><span>픽</span><select data-pick="' + key + '" aria-label="' + S.esc(l.name) + ' 픽 선택">' +
      PICKS.filter(function (p) { return p[0] !== 'seller' || l.sellerPick !== false; }).map(function (p) { return '<option value="' + p[0] + '"' + (p[0] === type ? ' selected' : '') + '>' + p[1] + '</option>'; }).join('') + '</select></label>' +
      '<label class="pick-name"' + (type === 'name' ? '' : ' hidden') + '><input data-pick-name="' + key + '" value="' + S.esc(l.pickName || '') + '" maxlength="20" placeholder="닉네임" autocomplete="off" aria-label="' + S.esc(l.name) + ' 픽 할 사람 닉네임"><span>픽</span></label></div>';
  }
  function setLine(key, props) {
    var apply = function (l) { if (l.productId + ':' + (l.packageType || 'standard') === key) for (var k in props) l[k] = props[k]; };
    var cart = S.load();
    cart.forEach(apply);
    S.save(cart);
    if (quote) quote.lines.forEach(apply);
  }
  document.addEventListener('change', function (e) {
    var key = e.target.getAttribute && e.target.getAttribute('data-pick');
    if (!key) return;
    setLine(key, { pickType: e.target.value });
    var box = $('.pick-name', e.target.closest('.pick'));
    box.hidden = e.target.value !== 'name';
    if (!box.hidden) $('input', box).focus();
  });
  document.addEventListener('input', function (e) {
    var key = e.target.getAttribute && e.target.getAttribute('data-pick-name');
    if (key) setLine(key, { pickName: e.target.value });
  });

  function renderLines(q) {
    var box = $('[data-co-lines]');
    if (!q || !q.lines.length) {
      box.innerHTML = '<div class="empty" style="padding:20px 0"><p>장바구니가 비어 있어요</p><a class="btn small" href="/">상품 보러 가기</a></div>';
      return;
    }
    box.innerHTML = q.lines.map(function (l) {
      var opt = (l.packageLabel ? l.packageLabel + ' · ' : '') + (l.useOpenOption
        ? [l.opened ? S.OPT.opened + ' ' + l.opened : '', l.unopened ? S.OPT.unopened + ' ' + l.unopened : '', l.card ? (S.OPT.card || '카드 개봉') + ' ' + l.card : ''].filter(Boolean).join(' · ')
        : '수량 ' + l.qty);
      return '<div class="cart-line">' +
        '<div class="thumb">' + (l.imageId ? '<img src="/img/' + l.imageId + '" alt="">' : '<span class="ph">?</span>') + '</div>' +
        '<div class="info"><div class="nm">' + S.esc(l.name) + '</div><div class="opt">' + S.esc(opt) + '</div>' +
        (l.problem ? '<div class="problem">' + S.esc(l.problem) + '</div>' : '') +
        '<label class="nobox"><input type="checkbox" data-nobox="' + l.productId + ':' + (l.packageType || 'standard') + '"' + (l.noBox ? ' checked' : '') + '><span>박스 제거</span></label>' + pickHtml(l) + '</div>' +
        '<div class="amt num">' + (l.lineAmount != null ? S.won(l.lineAmount) : '') + '</div></div>';
    }).join('');
  }

  // 2026-11-23 상품마다 박스 제거 선택: 장바구니(브라우저 저장)에 바로 반영
  document.addEventListener('change', function (e) {
    var key = e.target.getAttribute && e.target.getAttribute('data-nobox');
    if (!key) return;
    var cart = S.load();
    cart.forEach(function (l) { if (l.productId + ':' + (l.packageType || 'standard') === key) l.noBox = e.target.checked; });
    S.save(cart);
    if (quote) quote.lines.forEach(function (l) { if (l.productId + ':' + (l.packageType || 'standard') === key) l.noBox = e.target.checked; });
  });

  function renderSummary(q) {
    var sm = q && q.summary;
    $('[data-sum-items]').textContent = sm ? S.won(sm.itemsAmount) : '-';
    var mo = sm && sm.mergeOrder;
    $('[data-sum-ship]').textContent = sm ? (sm.deliveryType === 'keep' ? (sm.shippingFee ? S.won(sm.shippingFee) + ' (첫 킵 결제)' : (sm.keepFeeReason === 'paid' ? '무료 (이번 출고분 결제됨)' : '무료')) : (mo ? '무료 (합배송)' : (sm.shippingFee ? S.won(sm.shippingFee) : '무료'))) : '-';
    renderCoupons(sm);
    var gr = $('[data-sum-grade-row]');
    if (gr) {
      gr.hidden = !(sm && sm.gradeDiscount);
      $('[data-sum-grade-label]').textContent = sm && sm.gradeName ? sm.gradeName + ' 등급 할인' : '등급 할인';
      $('[data-sum-grade]').textContent = sm && sm.gradeDiscount ? '-' + S.won(sm.gradeDiscount) : '';
    }
    var gh = $('[data-grade-hint]');
    if (gh) { gh.hidden = !(sm && sm.gradeNote); gh.textContent = sm && sm.gradeNote ? sm.gradeNote : ''; }
    var pr = $('[data-sum-point-row]');
    if (pr) { pr.hidden = !(sm && sm.pointUsed); $('[data-sum-point]').textContent = sm ? '-' + sm.pointUsed.toLocaleString('ko-KR') + 'P' : ''; }
    $('[data-sum-total]').textContent = sm ? S.won(sm.total) : '-';
    var hint = $('[data-free-hint]');
    if (mo) {
      hint.hidden = false;
      hint.textContent = '배송 대기 중인 ‘' + mo.productLabel + '’ 상품에 함께 담아 보내드려요. 추가 배송비는 없어요.';
    } else if (sm && sm.deliveryType === 'direct' && sm.remainingForFree > 0) {
      hint.hidden = false;
      hint.innerHTML = (sm.includeKept && sm.keptAmount ? '킵 ' + S.won(sm.keptAmount) + '을 합산해도 ' : '') + '<b style="color:var(--pink-dd)">' + S.won(sm.remainingForFree) + '</b> 더 담으면 무료배송이에요';
    } else if (sm && sm.deliveryType === 'keep') {
      hint.hidden = false;
      hint.textContent = '킵 상품은 첫 주문 후 2주 동안 보관했다가 순차적으로 출고돼요. ' + (sm.keepFeeReason === 'first' ? '첫 킵 결제라 배송비가 붙고, 보관 기간 동안 추가 킵은 배송비가 없어요.' : '배송비는 이미 결제돼서 추가 배송비가 없어요.'); // 2026-12-04 고객 요청: 킵은 첫 주문 후 2주 보관
    } else hint.hidden = true;
    var ph = $('[data-point-hint]');
    if (ph && q) ph.textContent = sm && sm.maxPoints ? '이번 주문에서 최대 ' + sm.maxPoints.toLocaleString('ko-KR') + 'P 사용할 수 있어요' : '사용할 수 있는 포인트가 없어요';
    var pi = $('[data-point-input]');
    if (pi && sm && pointUse() > sm.pointUsed) pi.value = sm.pointUsed || '';
    syncButton();
  }

  function renderCoupons(sm) {
    var row = $('[data-coupon-row]');
    if (!row) return;
    var list = (sm && sm.coupons) || [];
    row.hidden = !list.length;
    if (!list.length) return;
    var sel = $('[data-coupon-select]', row);
    sel.innerHTML = '<option value="0">사용 안 함</option>' + list.map(function (c) {
      return '<option value="' + c.id + '">' + S.esc(c.name) + ' ' + S.won(c.amount) + (c.reusable ? ' · 여러 번' : '') + '</option>';
    }).join('');
    sel.value = String(sm.couponId || 0);
    $('[data-sum-coupon]', row).textContent = sm.couponDiscount ? '-' + S.won(sm.couponDiscount) : '';
  }

  function syncKeepMerge() {
    var box = $('[data-keep-merge]');
    if (!box) return;
    var enabled = delivery() === 'direct' && !mergeOption();
    box.hidden = !enabled;
    // 2026-12-08: 바로배송이면 킵은 항상 같이 출고 (선택 아님)
    var input = $('[name="includeKept"]', box);
    if (input) input.checked = enabled;
  }

  // 발송 대기 주문에 추가: 바로배송일 때만 보이고, 선택하면 받는 분 정보를 그 주문과 맞춘다
  function syncOrderMerge() {
    var box = $('[data-order-merge]');
    if (box) box.hidden = delivery() !== 'direct';
    var opt = mergeOption();
    var hint = $('[data-merge-addr-hint]');
    var addressSearch = $('[data-address-search]');
    if (box) {
      ADDR_KEYS.forEach(function (k) {
        var i = $('[name="' + k + '"]');
        if (i) {
          i.value = opt ? (opt.getAttribute('data-merge-' + k) || '') : addrOriginal[k];
          i.readOnly = opt ? true : addrReadOnly[k];
        }
      });
    }
    if (opt && !mergeWasActive && saveAddress) saveAddressChoice = saveAddress.checked;
    if (saveAddress) {
      saveAddress.checked = opt ? false : saveAddressChoice;
      saveAddress.disabled = !!opt;
      saveAddress.closest('label').hidden = !!opt;
    }
    if (addressSearch) addressSearch.hidden = !!opt;
    mergeWasActive = !!opt;
    if (hint) hint.hidden = true; // 2026-12-04 고객 요청: 배송정보의 '같이 보내드려요' 안내 문구 삭제
    syncKeepMerge();
  }

  function resetMergeChoice() {
    var none = $('input[name="mergeOrderId"][value="0"]');
    if (none) none.checked = true;
    syncOrderMerge();
  }

  function syncButton() {
    var sm = quote && quote.summary;
    var ok = quote && quote.lines.length && !quote.hasProblem && GM.live && payment() && !busy;
    placeBtn.disabled = !ok;
    if (!GM.live) placeBtn.textContent = '방송 중에만 주문할 수 있어요';
    else if (quote && quote.hasProblem) placeBtn.textContent = '품절·재고 부족 상품을 정리해 주세요';
    else if (busy) placeBtn.textContent = '처리 중…';
    else placeBtn.textContent = sm ? (sm.total === 0 ? '0원 · 포인트로 결제하기' : S.won(sm.total) + (payment() === 'card' ? ' 결제하기' : (payment() === 'bank' ? ' 주문하기 (무통장입금)' : ' 가상계좌 받기'))) : '결제하기';
    var nl = $('[data-not-live]');
    if (nl) nl.hidden = GM.live;
  }

  function refresh() {
    var cart = S.load();
    if (!cart.length) { quote = { lines: [] }; renderLines(quote); renderSummary(null); return; }
    var wantedMerge = mergeOrderId();
    S.api('POST', '/api/cart/quote', { lines: S.toLines(cart), deliveryType: delivery(), includeKept: includeKept(), mergeOrderId: wantedMerge, pointUse: pointUse(), couponId: couponChoice, paymentMethod: payment(), cashReceipt: cashReceipt() })
      .then(function (q) {
        if (wantedMerge && q.summary && !q.summary.mergeOrder) {
          S.toast('선택한 주문이 더 이상 발송 대기 상태가 아니에요', 'error');
          resetMergeChoice();
          refresh();
          return;
        }
        var byId = {};
        q.lines.forEach(function (l) { byId[l.productId + ':' + (l.packageType || 'standard')] = l; });
        // 계산을 기다리는 사이 고른 픽이 예전 값으로 되돌아가지 않게, 저장된 장바구니를 다시 읽어 맞춘다
        cart = S.load().filter(function (l) { return !!byId[l.productId + ':' + (l.packageType || 'standard')]; });
        // 2026-12-28 셀러픽을 받지 않는 상품에 골라 둔 셀러픽은 풀고 알린다
        cart.forEach(function (l) {
          if (l.pickType !== 'seller' || byId[l.productId + ':' + (l.packageType || 'standard')].sellerPick !== false) return;
          l.pickType = '';
          S.toast('"' + byId[l.productId + ':' + (l.packageType || 'standard')].name + '" 상품은 셀러픽을 할 수 없어요. 픽을 다시 골라 주세요.', 'error');
        });
        cart.forEach(function (l) { var line = byId[l.productId + ':' + (l.packageType || 'standard')]; line.pickType = l.pickType || ''; line.pickName = l.pickName || ''; });
        S.save(cart);
        quote = q;
        GM.live = q.live;
        renderLines(q);
        renderSummary(q);
      })
      .catch(function (e) { S.toast(e.message, 'error'); });
  }

  $$('input[name="delivery"]').forEach(function (r) { r.addEventListener('change', function () { syncOrderMerge(); refresh(); }); });
  $$('input[name="mergeOrderId"]').forEach(function (r) { r.addEventListener('change', function () { syncOrderMerge(); refresh(); }); });
  var keptToggle = $('[name="includeKept"]');
  if (keptToggle) keptToggle.addEventListener('change', refresh);
  $$('input[name="payment"]').forEach(function (r) {
    r.addEventListener('change', function () {
      var dep = $('[data-depositor]');
      if (dep) dep.hidden = payment() !== 'bank';
      syncCashReceipt();
      refresh();
    });
  });
  var couponSelect = $('[data-coupon-select]');
  if (couponSelect) couponSelect.addEventListener('change', function () { couponChoice = parseInt(couponSelect.value, 10) || 0; refresh(); });
  $$('input[name="cashReceiptType"]').forEach(function (r) { r.addEventListener('change', function () { syncCashReceipt(); refresh(); }); }); // 현금영수증을 신청하면 등급 할인이 빠지므로 금액을 다시 계산
  syncCashReceipt();
  var depInit = $('[data-depositor]');
  if (depInit) depInit.hidden = payment() !== 'bank';
  var pi = $('[data-point-input]');
  if (pi) {
    var t;
    pi.addEventListener('input', function () { clearTimeout(t); t = setTimeout(refresh, 400); });
    $('[data-point-max]').addEventListener('click', function () {
      if (quote && quote.summary) { pi.value = quote.summary.maxPoints || ''; refresh(); }
    });
  }
  $('[data-edit-addr]').addEventListener('click', function () {
    $('[data-addr-form]').hidden = false;
    $('[data-addr-view]').hidden = true;
    this.hidden = true;
  });
  document.addEventListener('gm:live', function (e) { GM.live = e.detail.live; syncButton(); refresh(); }); // 방송이 끝나면 금액도 함께 숨긴다
  // 장바구니 시트에서 수량을 바꾸고 닫으면 다시 계산
  window.addEventListener('storage', refresh);
  $$('[data-close-sheet]').forEach(function (b) { b.addEventListener('click', function () { setTimeout(refresh, 50); }); });
  var bd = $('[data-backdrop]');
  if (bd) bd.addEventListener('click', function () { setTimeout(refresh, 50); });

  function val(name) { var el = $('[name="' + name + '"]'); return el ? el.value : ''; }

  placeBtn.addEventListener('click', function () {
    if (busy) return;
    var form = $('[data-addr-form]');
    if (form && !form.checkValidity()) {
      form.reportValidity();
      return;
    }
    var noName = $$('[data-pick-name]').filter(function (i) { return !i.closest('.pick-name').hidden && !i.value.trim(); })[0];
    if (noName) { S.toast('누구 픽인지 닉네임을 적어 주세요', 'error'); noName.focus(); return; }
    if (!val('address1')) { S.toast('주소를 입력해 주세요', 'error'); return; }
    busy = true; syncButton();
    var body = {
      lines: S.toLines(),
      deliveryType: delivery(),
      includeKept: includeKept(),
      mergeOrderId: mergeOrderId(),
      paymentMethod: payment(),
      pointUse: pointUse(),
      couponId: couponChoice,
      depositorName: val('depositorName'),
      buyerNote: val('buyerNote'),
      anonymous: ($('[name="anonymous"]') || {}).checked || false,
      email: val('email'),
      cashReceipt: cashReceipt(),
      saveAddress: ($('[name="saveAddress"]') || {}).checked || false,
      recipient: { name: val('name'), phone: val('phone'), zipcode: val('zipcode'), address1: val('address1'), address2: val('address2'), memo: val('memo') },
    };
    S.api('POST', '/api/orders', body).then(function (r) {
      // 주문이 만들어졌으므로 장바구니 비우기 (재고는 선점됨)
      S.save([]);
      if (r.payment) return window.GMPay.requestCard(r.payment, r.redirect);
      location.href = r.redirect + '?placed=1';
    }).catch(function (e) {
      busy = false;
      S.toast(e.message, 'error');
      refresh();
    });
  });

  syncOrderMerge();
  refresh();
})();
