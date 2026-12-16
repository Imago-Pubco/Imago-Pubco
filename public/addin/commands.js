/*
 * Imago signature add-in for Outlook (classic Windows, new Outlook, Mac, web).
 *
 *  - onNewMessageCompose: runs when a message, reply or forward is opened for writing, asks the Imago server which
 *    signature this person gets, and puts it in the message.
 *  - insertSignature: the ribbon button, same thing on demand.
 *
 * The server knows who is asking from the Office single sign-on token (Microsoft Entra). If single sign-on is not set up
 * it falls back to the mailbox address, which the server only accepts when the administrator allowed it.
 */
/* global Office */

(function () {
  'use strict';

  var ORIGIN = (function () {
    // Hosted pages know their origin; the desktop JS-only runtime does not, so the manifest-time address is used.
    try {
      if (typeof location !== 'undefined' && /^https:/.test(location.origin)) return location.origin;
    } catch (e) {
      /* no location in the headless runtime */
    }
    return '';
  })();

  function endpoint() {
    return (ORIGIN || self.__IMAGO_ORIGIN__ || '') + '/api/sig/resolve';
  }

  var tokenError = '';

  function getToken() {
    return new Promise(function (resolve) {
      try {
        Office.auth.getAccessToken({ allowSignInPrompt: false, allowConsentPrompt: false, forMSGraphAccess: false }).then(resolve, function (e) {
          tokenError = e && e.code ? String(e.code) : 'erreur';
          resolve('');
        });
      } catch (e) {
        tokenError = e && e.code ? String(e.code) : 'indisponible';
        resolve('');
      }
    });
  }

  function composeKind(item) {
    return new Promise(function (resolve) {
      if (!item || !item.getComposeTypeAsync) return resolve('new');
      item.getComposeTypeAsync(function (r) {
        var t = r && r.status === Office.AsyncResultStatus.Succeeded && r.value ? r.value.composeType : 'newMail';
        resolve(t === 'reply' || t === 'forward' ? 'reply' : 'new');
      });
    });
  }

  // Which mailbox is the message written from? A shared mailbox (or another address the person may send as) is not
  // the signed-in person: its owner when Outlook says so (requirement set 1.8), else the "From" address of the draft.
  function fromOther(item, done) {
    try {
      if (!item || !item.from || !item.from.getAsync) return done('');
      item.from.getAsync(function (r) {
        var a = r && r.status === Office.AsyncResultStatus.Succeeded && r.value && r.value.emailAddress ? String(r.value.emailAddress).toLowerCase() : '';
        var me = String((Office.context.mailbox.userProfile && Office.context.mailbox.userProfile.emailAddress) || '').toLowerCase();
        done(a && a !== me ? a : '');
      });
    } catch (e) {
      done('');
    }
  }
  function sharedOwner(item) {
    return new Promise(function (resolve) {
      try {
        if (!item || !item.getSharedPropertiesAsync) return fromOther(item, resolve);
        item.getSharedPropertiesAsync(function (r) {
          if (r && r.status === Office.AsyncResultStatus.Succeeded && r.value && r.value.owner) resolve(r.value.owner);
          else fromOther(item, resolve);
        });
      } catch (e) {
        fromOther(item, resolve);
      }
    });
  }
  function fetchSignature(kind) {
    return Promise.all([getToken(), sharedOwner(Office.context.mailbox.item)]).then(function (both) {
      var token = both[0];
      var headers = { 'Content-Type': 'application/json', 'X-Imago': '1' };
      var body = { kind: kind };
      if (both[1]) body.mailbox = both[1];
      if (token) headers.Authorization = 'Bearer ' + token;
      else body.email = Office.context.mailbox.userProfile.emailAddress;
      var how = (token ? 'jeton' : 'sans jeton, code Office ' + (tokenError || '?')) + (body.mailbox ? ', boîte ' + body.mailbox : '');
      return fetch(endpoint(), { method: 'POST', headers: headers, body: JSON.stringify(body) }).then(function (res) {
        if (res.ok) return res.json();
        // Say why (the server's error code) so an administrator can tell a missing sign-in from an unknown mailbox.
        return res.json().catch(function () { return {}; }).then(function (j) {
          throw new Error('HTTP ' + res.status + (j && j.error ? ' ' + j.error : '') + ' (' + how + ')');
        });
      });
    });
  }

  function setSignature(item, html) {
    return new Promise(function (resolve, reject) {
      item.body.setSignatureAsync(html, { coercionType: Office.CoercionType.Html }, function (r) {
        if (r.status === Office.AsyncResultStatus.Succeeded) resolve();
        else reject(new Error(r.error && r.error.message));
      });
    });
  }

  function apply() {
    var item = Office.context.mailbox.item;
    return composeKind(item)
      .then(fetchSignature)
      .then(function (out) {
        if (out && out.html) return setSignature(item, out.html).then(function () { return out; });
        return out;
      });
  }

  function notify(item, message) {
    try {
      item.notificationMessages.replaceAsync('imago-sig', { type: 'informationalMessage', message: message, icon: 'Icon.16', persistent: false });
    } catch (e) {
      /* notifications are optional */
    }
  }

  // Fired by Outlook for every new message, reply and forward.
  function onNewMessageCompose(event) {
    apply().then(
      function () { event.completed(); },
      function () { event.completed(); }, // never block the user from writing
    );
  }

  // Ribbon button.
  function insertSignature(event) {
    var item = Office.context.mailbox.item;
    apply().then(
      function (out) {
        if (!out || !out.html) notify(item, 'Aucune signature n’est assignée à votre compte.');
        event.completed();
      },
      function (err) {
        notify(item, 'Impossible de récupérer la signature. Réessayez plus tard ou contactez votre administrateur. [' + (err && err.message ? err.message : 'erreur réseau') + ']');
        event.completed();
      },
    );
  }

  Office.onReady(function () {});
  Office.actions.associate('onNewMessageCompose', onNewMessageCompose);
  Office.actions.associate('insertSignature', insertSignature);
})();
