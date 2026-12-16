/* Imago add-in: the "Choisir une signature" pane. Lists every signature offered to the person (or the shared mailbox) and inserts the one picked. */
/* global Office */
(function () {
  'use strict';
  var out = document.getElementById('out');

  function getToken() {
    return new Promise(function (resolve) {
      try {
        Office.auth.getAccessToken({ allowSignInPrompt: false, allowConsentPrompt: false, forMSGraphAccess: false }).then(resolve, function () {
          resolve('');
        });
      } catch (e) {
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
  function setSignature(html, done) {
    Office.context.mailbox.item.body.setSignatureAsync(html, { coercionType: Office.CoercionType.Html }, function (r) {
      done(r.status === Office.AsyncResultStatus.Succeeded ? '' : (r.error && r.error.message) || 'Erreur');
    });
  }
  function fail(msg) {
    out.className = 'err';
    out.textContent = msg;
  }

  function show(choices) {
    out.className = '';
    out.textContent = '';
    if (!choices || !choices.length) {
      out.className = 'muted';
      out.textContent = 'Aucune signature n’est offerte à ce compte.';
      return;
    }
    choices.forEach(function (c) {
      var box = document.createElement('div');
      box.className = 'opt';
      var head = document.createElement('div');
      head.className = 'opt-head';
      var name = document.createElement('span');
      name.className = 'opt-name';
      name.textContent = c.name;
      if (c.auto) {
        var tag = document.createElement('span');
        tag.className = 'tag';
        tag.textContent = 'par défaut';
        name.appendChild(tag);
      }
      var btn = document.createElement('button');
      btn.textContent = 'Utiliser';
      var msg = document.createElement('span');
      msg.className = 'muted';
      btn.onclick = function () {
        setSignature(c.html, function (err) {
          msg.className = err ? 'err' : 'muted';
          msg.textContent = err ? err : 'Insérée.';
        });
      };
      var right = document.createElement('span');
      right.appendChild(msg);
      right.appendChild(document.createTextNode(' '));
      right.appendChild(btn);
      head.appendChild(name);
      head.appendChild(right);
      var prev = document.createElement('div');
      prev.className = 'prev';
      // Server-sanitized HTML, previewed in a sandboxed frame.
      var frame = document.createElement('iframe');
      frame.setAttribute('sandbox', '');
      frame.style.cssText = 'width:100%;height:150px;border:0';
      frame.srcdoc = c.html;
      prev.appendChild(frame);
      box.appendChild(head);
      box.appendChild(prev);
      out.appendChild(box);
    });
  }

  Office.onReady(function () {
    var item = Office.context.mailbox.item;
    Promise.all([getToken(), composeKind(item), sharedOwner(item)])
      .then(function (v) {
        var headers = { 'Content-Type': 'application/json', 'X-Imago': '1' };
        var body = { kind: v[1], list: true };
        if (v[2]) body.mailbox = v[2];
        if (v[0]) headers.Authorization = 'Bearer ' + v[0];
        else body.email = Office.context.mailbox.userProfile.emailAddress;
        return fetch('/api/sig/resolve', { method: 'POST', headers: headers, body: JSON.stringify(body) })
          .then(function (res) {
            if (!res.ok) throw new Error('HTTP ' + res.status);
            return res.json();
          })
          .then(function (j) {
            show(j.choices);
          });
      })
      .catch(function () {
        fail('Impossible de récupérer les signatures. Réessayez plus tard ou contactez votre administrateur.');
      });
  });
})();
