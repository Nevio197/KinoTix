(() => {
  'use strict'

  const messages = {
    denied:'Dieser Raum ist nicht zugänglich. Prüfe den Code oder bitte um eine neue Einladung.',
    expired:'Die Einladung ist abgelaufen. Bitte um einen neuen Raum.',
    full:'In diesem Raum sind schon alle Plätze belegt.',
    invalid:'Diese Aktion ist für den aktuellen Raum nicht möglich.',
    conflict:'Inzwischen gab es eine neuere Änderung. Der aktuelle Stand wurde übernommen.',
    waiting:'Noch nicht alle sind bereit. Die gastgebende Person prüft ihre Fassung zuerst.',
    forbidden:'Nur die gastgebende Person darf das gerade steuern.',
    limit:'Zu viele Versuche. Warte kurz und versuche es erneut.',
    missing:'Dieser Titel ist in deinen Katalogen nicht abspielbar.',
    version:'Die Laufzeit oder Fassung passt nicht zum Raum.',
  }
  const explain = error => messages[error?.code || error?.error || error?.message] ||
    'Die Verbindung ist unterbrochen. KinoTix versucht es erneut.'
  const key = media => JSON.stringify([media?.id, media?.alias, media?.season, media?.episode])
  const member = state => state?.members?.find(row => row.me)
  const titleKey = 'KinoTix Together'

  function create({root, el, button, focus, navigate, route, store, account, historyFor, poster, timeLabel}) {
    const guide = KinoTVGuide
    let client, state, profile, active, pending, resolver
    let candidates = new Map()
    let preferred, mediaKey, invite, missing, lastSeen, notice = ''
    let command = 0, selecting = false, opening = false

    function roomKey() { return store.scope() + '.room' }

    function saved() {
      try {
        const prior = JSON.parse(localStorage.getItem(roomKey()))
        if (prior?.expires > Date.now() && /^[a-f0-9-]{36}$/i.test(prior.room)) return prior.room
      } catch {}
    }

    function saveRoom() {
      if (!state || !profile || store.scope() !== profile) return
      try { localStorage.setItem(roomKey(), JSON.stringify({room:state.room, expires:state.expires})) } catch {}
    }

    function reset() {
      resolver?.abort()
      resolver = null
      client?.stop()
      client = state = pending = profile = preferred = mediaKey = invite = missing = null
      active?.close()
      active = null
      candidates.clear()
      selecting = opening = false
      notice = ''
      command = 0
    }

    function dismiss() {
      reset()
      navigate({name:'together'}, {reset:true})
    }

    function row(...nodes) {
      const bar = el('div', 'action-row')
      bar.append(...nodes)
      return bar
    }

    function action(label, callback, name, primary = false) {
      return button(label, callback, {focus:'room-' + name, className:'action' + (primary ? ' primary' : '')})
    }

    function titleBox(label, detail) {
      const block = el('div', 'party-heading')
      block.append(el('span', 'badge', titleKey), el('h1', '', label))
      if (detail) block.append(el('p', '', detail))
      return block
    }

    function hintFor(hint, text) {
      hint.textContent = text || ''
      hint.hidden = !text
    }

    function identityPanel() {
      const panel = el('section', 'party')
      const message = account.status().connected ? 'Nur „Mein Profil“ hat eine eindeutige Zuordnung zum Konto.' :
        'Ein privater Filmabend braucht zwei angemeldete Konten. Jeder spielt seine eigene verfügbare Quelle ab.'
      panel.append(titleBox('Zusammen schauen', message))
      const open = account.status().connected ?
        action('Profil wechseln', () => navigate({name:'profiles'}), 'profiles', true) :
        action('Mit Google anmelden', () => navigate({name:'sync'}), 'account', true)
      panel.append(row(open))
      root.append(panel)
      focus(open)
    }

    function hub() {
      if (!store.primary()) { identityPanel(); return }
      const panel = el('section', 'party')
      panel.append(titleBox('Gemeinsamer Filmabend',
        'Öffne einen Titel und wähle „Together starten“. Oder entscheide mit einer zweiten Person im Film-Match.'))
      const options = row()
      const previous = saved()
      // Only a deliberate return from this list invalidates an old lobby
      // confirmation. The shared client's ordinary polls remain plain state.
      if (previous) options.append(action('Raum fortsetzen', () => void open({op:'state', room:previous, rejoin:true}), 'resume', true))
      options.append(action('Film auswählen', () => navigate({name:'home'}), 'choose', !previous),
        action('Film-Match starten', () => void open({op:'create', mode:'match'}), 'match'))
      const fields = el('div', 'party-join')
      const entry = el('div')
      const code = el('input', 'party-code')
      code.type = 'text'
      code.autocomplete = 'off'
      code.spellcheck = false
      code.dataset.focus = 'room-code'
      code.setAttribute('aria-label', 'Raumcode oder Einladungslink')
      code.placeholder = '12-stelliger Raumcode'
      code.maxLength = 90
      const hint = el('p', 'party-info')
      hint.setAttribute('role','status')
      hintFor(hint, '')
      function join() {
        let value
        try { value = KinoRoom.code(code.value.trim()) } catch {}
        if (!value || !/^[0-9A-F]{12}$/.test(value)) { hintFor(hint, 'Gib alle zwölf Zeichen deines Raumcodes ein.'); return }
        void open({op:'join', code:value})
      }
      code.addEventListener('keydown', event => {
        if (event.key === 'Enter') { event.preventDefault(); join() }
      })
      const enter = action('Beitreten', join, 'join', true)
      const edit = value => {
        code.value = value.slice(0, 12)
        hintFor(hint, '')
        if (code.value.length === 12) focus(enter)
      }
      const keys = el('div', 'party-keys grid')
      for (const letter of '0123456789ABCDEF') {
        keys.append(action(letter, () => edit(code.value + letter), 'key-' + letter))
      }
      keys.append(action('←', () => edit(code.value.slice(0, -1)), 'erase'),
        action('Leeren', () => edit(''), 'clear'))
      entry.append(el('h2', '', 'Einladung erhalten?'), row(code, enter), hint, keys)
      const privacy = el('aside', 'party-note')
      privacy.append(el('h2', '', 'Privater Raum'),
        el('p', '', 'Teilt den Code nur mit euren Gästen. Der Raum überträgt weder Videos noch private Quellen.'),
        el('p', '', 'Für das Film-Match werden bis zu 200 Filmkennungen aus deinem Katalog mit der anderen Auswahl abgeglichen. Einzelstimmen bleiben verdeckt.'))
      fields.append(entry, privacy)
      panel.append(options, fields)
      root.append(panel)
      focus(options.querySelector('button'))
    }

    function loading(label) {
      root.replaceChildren(titleBox(label), el('p','status loading','Verbindung wird geprüft …'))
      const cancel = action('Zurück', dismiss, 'cancel')
      root.append(row(cancel))
      focus(cancel)
    }

    async function open(parameters, selected) {
      if (opening) return
      if (!store.primary()) { navigate({name:'together'}); return }
      reset()
      profile = store.scope()
      opening = true
      preferred = selected?.title
      navigate({name:'room'}, {replace:true})
      const attempt = pending = {}
      loading(parameters.mode === 'match' ? 'Film-Match starten' : 'Raum öffnen')
      const live = () => attempt === pending && store.scope() === profile && store.primary()
      try {
        await guide.ready
        if (!live()) return
        if (parameters.mode === 'watch') {
          parameters.media = await guide.media(selected.title, selected.episode)
          if (!parameters.media) throw Error('missing')
        }
        if (parameters.mode === 'match') {
          const inventory = await guide.matching()
          if (!live()) return
          if (!inventory.size) throw Error('missing')
          candidates = inventory
          parameters.items = [...candidates.keys()]
        }
        if (!live()) return
        client = new KinoRoom.Client({
          rpc: payload => {
            if (!live()) throw Error('denied')
            return account.features('room', payload)
          },
          onState: next => { if (live()) onState(next) },
          onError: error => { if (live()) onError(error) }
        })
        const result = await client.open(parameters)
        if (!live()) return
        if (!state && result?.room) onState(result)
        if (!state) throw Error(result?.error || 'denied')
        if (state.mode === 'match' && !candidates.size) {
          const inventory = await guide.matching()
          if (!live()) return
          candidates = inventory
          await send('items', {items:[...candidates.keys()]})
          if (live()) paintMatch()
        }
      } catch (error) {
        if (!live()) return
        if (parameters.op === 'state' && ['denied','expired'].includes(error?.code || error?.message)) {
          try { localStorage.removeItem(roomKey()) } catch {}
        }
        reset()
        const retry = action('Erneut versuchen', () => void open({...parameters}, selected), 'retry', true)
        root.replaceChildren(titleBox('Raum konnte nicht geöffnet werden',
          messages[error?.code || error?.message] || 'Prüfe deine Verbindung und versuche es erneut.'),
          row(retry, action('Zurück', dismiss, 'cancel')))
        focus(retry)
      } finally { if (live()) opening = false }
    }

    function onState(next) {
      if (!next?.room || (state && next.room !== state.room) || next.rev < (state?.rev ?? -1)) return
      const changedRoom = !state
      const recheck = state && !next.started && member(next)?.reason === 'recheck' &&
        !member(next)?.ready && (member(state)?.ready || member(state)?.reason !== 'recheck')
      state = next
      lastSeen = Date.now()
      if (changedRoom) saveRoom()
      if (notice.startsWith('Die Verbindung')) notice = ''
      invite = next.host ? next.code : null
      if (next.mode === 'match') { paintMatch(); return }
      const changed = mediaKey !== key(next.media)
      if (changed || recheck) {
        mediaKey = key(next.media)
        missing = selecting = false
        notice = ''
        void prepare()
      } else {
        active?.refresh()
        if (!active && missing && !selecting) updateStatus(root)
      }
    }

    function onError(error) {
      notice = explain(error)
      if (opening && !state) return
      if (['denied','expired'].includes(error?.code || error?.message)) {
        try { localStorage.removeItem(roomKey()) } catch {}
        const description = notice
        reset()
        navigate({name:'room'}, {replace:true})
        const again = action('Zu Together', dismiss, 'cancel', true)
        root.replaceChildren(titleBox('Raum beendet', description), row(again))
        focus(again)
        return
      }
      updateStatus(root)
      active?.refresh()
    }

    async function send(operation, extra = {}) {
      if (!client) return false
      const current = client
      command++
      notice = ''
      try {
        const reply = await current.send(operation, extra)
        if (client !== current) return false
        if (reply?.ok === false) {
          notice = explain(reply)
          return false
        }
        return true
      } catch (error) {
        if (client === current) onError(error)
        return false
      } finally {
        if (client === current) {
          command--
          active?.refresh()
          updateStatus(root)
        }
      }
    }

    async function leave() {
      if (!client) { dismiss(); return }
      const current = client
      command++
      try {
        await current.leave()
        if (client !== current) return
        try { localStorage.removeItem(roomKey()) } catch {}
        dismiss()
      } catch {
        if (client !== current) return
        // Keep the room ID for an explicit retry after connectivity returns.
        const reason = 'Der Austritt konnte nicht bestätigt werden. Du kannst den Raum später erneut öffnen.'
        dismiss()
        root.prepend(el('p','party-info',reason))
      } finally { if (client === current) command-- }
    }

    function updateStatus(container) {
      if (!state) return
      const members = container.querySelector('.party-members')
      if (members) {
        const labels = state.members.map(person => {
          const who = [person.me ? 'Du' : 'Gast ' + person.seat, person.host && 'Gastgeber'].filter(Boolean).join(' · ')
          const status = !person.online ? 'Offline' : person.buffering ? 'Lädt …' : person.reason === 'version' ?
            'Andere Fassung' : person.reason === 'missing' ? 'Quelle fehlt' : state.mode === 'match' ? 'Verbunden' :
              person.ready ? 'Bereit' : 'Wartet'
          return who + '  ·  ' + status
        })
        if (members.dataset.names !== JSON.stringify(labels)) {
          members.dataset.names = JSON.stringify(labels)
          members.replaceChildren(...labels.map(text => el('li','',text)))
        }
      }
      const indicator = container.querySelector('.party-connection')
      if (indicator) indicator.textContent = client?.online && Date.now() - lastSeen < 5000 ? 'Verbunden' : 'Verbindung wird aufgebaut …'
      const hint = container.querySelector('.party-info')
      if (hint) hintFor(hint, notice || messages[member(state)?.reason] || '')
      const invitation = container.querySelector('.party-invite')
      if (invitation) {
        const value = state.host && invite && /^[A-F0-9]{12}$/.test(invite) ? invite : ''
        invitation.hidden = !value
        if (value && value !== invitation.dataset.value) {
          invitation.dataset.value = value
          const qr = qrcode(0, 'M')
          qr.addData('kinotix://join/' + value)
          qr.make()
          const picture = el('div', 'qr-code')
          picture.innerHTML = qr.createSvgTag({cellSize:6, margin:4, scalable:true})
          invitation.replaceChildren(el('span','badge','Raumcode'), el('strong','',value.match(/.{4}/g).join(' ')),
            picture, el('p','caption','Einladung nur privat weitergeben.'))
        }
      }
    }

    function details() {
      const members = el('ul','party-members')
      const info = el('p','party-info')
      info.setAttribute('role','status')
      const connection = el('p','party-connection')
      const side = el('div','party-side')
      side.append(connection, members, info, el('div','party-invite'))
      return side
    }

    async function prepare(manual) {
      resolver?.abort()
      const next = resolver = new AbortController()
      const current = () => !next.signal.aborted && next === resolver && state
      if (route().name !== 'room') navigate({name:'room'}, {replace:true})
      loading('Eigene Quelle prüfen')
      const target = state.media
      const result = await (manual ? guide.verify(manual, target, next.signal) :
        guide.resolve(target, preferred, next.signal)).catch(() => null)
      if (!current()) return
      if (!result) {
        missing = true
        showMissing()
        void send('ready', {ready:false, media:target})
        return
      }
      preferred = result.title
      missing = selecting = false
      navigate({name:'player', ...result, together:state.room, startPlaying:false, position:0}, {replace:true})
    }

    function showMissing() {
      const panel = el('section','party party-two')
      const body = el('div')
      const text = state.media.season ? 'Staffel ' + state.media.season + ' · Folge ' + state.media.episode + ' fehlt in dieser Fassung.' :
        'Dein Katalog konnte den Film nicht eindeutig zuordnen.'
      const field = el('input','party-code')
      field.type = 'search'
      field.setAttribute('aria-label','Titel im eigenen Katalog suchen')
      field.placeholder = 'Titel im eigenen Katalog'
      field.maxLength = 125
      const matches = el('div','party-results')
      const find = action('Suchen', async () => {
        if (!field.value.trim()) return
        selecting = true
        const ticket = field.value.trim()
        matches.replaceChildren(el('p','status loading','Titel werden gesucht …'))
        const rows = await KinoProvider.search(ticket).catch(() => [])
        if (!panel.isConnected || ticket !== field.value.trim()) return
        matches.replaceChildren(...rows.slice(0, 8).map((row,index) =>
          action(row.title, () => void prepare(row), 'result-' + index)))
        if (!matches.children.length) matches.append(el('p','status','Keine passenden Katalogtitel gefunden.'))
        else focus(matches.querySelector('button'))
      }, 'find', true)
      field.onkeydown = event => { if (event.key === 'Enter') find.click() }
      body.append(titleBox('Quelle fehlt', text + ' Du kannst selbst suchen. Vor dem Abspielen prüft KinoTix die Kennung erneut.'),
        row(field, find), row(action('Noch einmal prüfen', () => void prepare(), 'resolve'),
          action('Raum verlassen', leave, 'leave')), matches)
      panel.append(body, details())
      root.replaceChildren(panel)
      updateStatus(panel)
      focus(field)
    }

    function paintMatch() {
      if (!state || state.mode !== 'match') return
      const own = state.votes || {}
      const films = (state.items || []).filter(id => candidates.has(id))
      const matched = (state.matches || []).filter(id => candidates.has(id))
      const id = films.find(id => !own[id]) ||
        [...candidates.keys()].find(id => own[id] === 'later' && films.includes(id))
      const rowTitle = candidates.get(id)
      const signature = JSON.stringify([id, films.length, matched, own, state.members.length])
      if (root.querySelector('.party-match')?.dataset.signature === signature) { updateStatus(root); return }
      const previous = document.activeElement?.dataset.focus
      const panel = el('section','party party-two party-match')
      panel.dataset.signature = signature
      const body = el('div')
      const waiting = state.members.length < 2
      body.append(titleBox('Film-Match', waiting ? 'Noch allein. Teile den Raumcode mit genau einer zweiten Person.' :
        'Deine Stimmen bleiben verdeckt. Zwei Ja-Stimmen ergeben einen Treffer.'))
      if (matched.length) {
        const hits = el('div','party-hits')
        hits.append(el('h2','','Eure Treffer'))
        for (const [index, match] of matched.entries()) {
          const film = candidates.get(match)
          hits.append(action('Zusammen starten · ' + film.title, () => {
            preferred = film
            void send('watch', {id:match})
          }, 'watch-' + index, true))
        }
        body.append(hits)
      }
      if (!waiting && rowTitle) {
        const vote = choice => {
          if (command || !panel.isConnected) return
          if (choice === 'later') {
            const others = films.filter(other => other !== id && own[other] === 'later')
            if (others.length) {
              // Move only this local presentation order. No other vote is revealed.
              candidates.delete(id)
              candidates.set(id, rowTitle)
            }
          }
          void send('vote', {id, vote:choice})
        }
        const choice = el('div','party-choice')
        const card = button('', () => vote('later'), {focus:'room-film', className:'card', aria:rowTitle.title})
        card.append(poster(rowTitle))
        card.onkeydown = event => {
          if (!['ArrowLeft','ArrowRight'].includes(event.key)) return
          event.preventDefault()
          event.stopPropagation()
          if (!event.repeat) vote(event.key === 'ArrowLeft' ? 'no' : 'yes')
        }
        const info = el('div')
        info.append(el('span','badge',own[id] === 'later' ? 'Für später vorgemerkt' : films.filter(item => !own[item]).length + ' offen'),
          el('h2','',rowTitle.title), el('p','', [rowTitle.year, rowTitle.genres?.join(', ')].filter(Boolean).join(' · ')),
          row(action('← Nein', () => vote('no'), 'no'),
            action('Später', () => vote('later'), 'later'),
            action('Ja →', () => vote('yes'), 'yes', true)),
          el('p','caption','Auf dem Poster mit ← oder → abstimmen. OK merkt den Film für später.'))
        choice.append(card, info)
        body.append(choice)
      } else if (!waiting) {
        const help = !films.length ? 'Keine gemeinsamen Filme gefunden. Prüft eure Kataloge und gleicht die Auswahl erneut ab.' :
          matched.length ? 'Ihr habt alle Filme bewertet.' : 'Noch kein gemeinsames Ja. Vielleicht stimmt die andere Person noch ab.'
        body.append(el('p','party-note',help))
      }
      const refresh = action('Auswahl abgleichen', async () => {
        const next = await guide.matching().catch(() => null)
        if (!panel.isConnected || !next) return
        candidates = next
        await send('items', {items:[...candidates.keys()]})
        paintMatch()
      }, 'refresh')
      body.append(row(refresh, action('Raum verlassen', leave,'leave')))
      panel.append(body, details())
      root.replaceChildren(panel)
      updateStatus(panel)
      const same = [...panel.querySelectorAll('button')].find(node => node.dataset.focus === previous)
      focus(same || panel.querySelector('[data-focus="room-film"]') || panel.querySelector('button'))
    }

    function attach(session, tools) {
      if (!state || state.room !== route().together || state.mode !== 'watch') return null
      const {video, panel, title, episode} = session
      let prepared = false, approved = false, started = false, disconnected = false
      let stalledAt = null, pendingBuffer = false, retryBufferAt = 0, observed = state
      let stallPoint = null, lastFrame = null
      let checkedDuration = 0, working = false, blocked = false
      const current = () => active === controller && !!client && session.panel.isConnected
      const lobby = el('section','party party-two room-overlay')
      const main = el('div')
      const waiting = el('p','room-preparation','Quelle wird geprüft …')
      const heading = title.title + (title.isSeries ? ' · S' + episode.season + ' F' + episode.episode : '')
      const ready = action('Ich bin bereit', () => void confirm(), 'ready', true)
      const start = action('Countdown starten', () => void begin(0), 'start', true)
      const resume = action('Fortsetzen', () => {
        const entry = historyFor(title)
        const progress = entry?.positions[episode.season + ':' + episode.episode]
        void begin(progress?.finished ? 0 : progress?.seconds || 0)
      }, 'continue')
      const lock = action('', () => void send('lock', {locked:!state.locked}), 'lock')
      const hide = action('Zum Film', closeMenu, 'close', true)
      const retry = action('Quelle erneut prüfen', () => void prepare(), 'resolve')
      const exit = action('Raum verlassen', leave, 'leave')
      const trigger = action('Together', openMenu, 'menu')
      const timer = el('div','room-countdown')
      timer.setAttribute('role','status')
      timer.hidden = true
      const badge = el('div','room-state')
      badge.hidden = true
      const controls = panel.querySelector('.player-controls')
      main.append(titleBox(heading, 'Alle sehen dieselbe Fassung über ihre eigene Quelle.'), waiting,
        row(ready, start, resume, hide), row(lock, retry, exit))
      lobby.append(main, details())
      tools.append(trigger)
      panel.append(lobby, timer, badge)

      function openMenu() {
        if (!current()) return
        lobby.hidden = false
        controls.inert = true
        refresh()
        focus([hide, ready, start, lock, retry, exit].find(node => !node.hidden && !node.disabled))
      }

      function closeMenu() {
        if (!current() || !approved || !state.started || !member(state)?.ready) return false
        lobby.hidden = true
        controls.inert = false
        session.showControls()
        focus(controls.querySelector('[data-focus="pause"]'))
        return true
      }

      async function begin(position) {
        if (command || !state.host || !member(state)?.ready || !approved || !checkedDuration || !prepared || state.started || !hasData()) return
        await send('start', {position})
      }

      async function confirm() {
        if (!current() || !prepared || working || !hasData()) return
        const variant = session.selected
        const duration = video.duration
        if (!Number.isFinite(duration) || duration <= 0) return
        working = true
        const update = {media:state.media, duration, ready:true}
        const edition = KinoCore.norm(variant?.edition || title.edition)
        if (edition) update.edition = await KinoFormats.sha256(edition)
        if (!current()) return
        if (session.selected !== variant || !prepared || !hasData()) {
          working = false
          refresh()
          return
        }
        const success = await send('ready', update)
        if (!current()) return
        // A provider can fail over even while the server is handling a ready
        // message. Never apply the old duration or edition to its replacement.
        if (session.selected !== variant || !prepared || !hasData()) {
          working = false
          refresh()
          if (prepared && hasData()) void confirm()
          return
        }
        approved = Boolean(success && member(state)?.ready)
        working = false
        if (approved) {
          checkedDuration = duration
          if (state.started) closeMenu()
        }
        refresh()
        if (approved && !state.started && state.host) focus(start.disabled ? lock : start)
        if (approved && !state.started && !state.host) focus(exit)
      }

      function canControl() {
        return current() && started && member(state)?.ready &&
          (!state.locked || state.host) && Date.now() - lastSeen < 5000
      }

      function refresh() {
        if (!current()) return
        const me = member(state)
        const wasStarted = started
        started = Boolean(state.started && approved && prepared && checkedDuration > 0 && me?.ready)
        const available = state.members.filter(row => row.online)
        const allReady = available.length >= 2 && available.every(person => person.ready)
        const hostReady = Boolean(state.members.find(person => person.host)?.ready)
        const preparedLabel = prepared ? 'Geprüft · ' + timeLabel(video.duration) + ' Laufzeit' :
          blocked && session.videoMissing ? 'Keine Videospur erkannt. Ein Film mit Bild ist erforderlich.' :
            blocked ? 'Quelle nicht verfügbar' : 'Quelle wird geprüft …'
        waiting.textContent = [preparedLabel, !me?.ready && me?.reason === 'recheck' && 'Bitte bestätige deine Bereitschaft erneut.',
          !state.host && !hostReady && 'Die gastgebende Person prüft zuerst.',
          approved && !state.started && (allReady ? 'Alle sind bereit.' : 'Es fehlen noch Zusagen.')].filter(Boolean).join(' · ')
        ready.hidden = Boolean(me?.ready && approved)
        ready.disabled = !prepared || working || !state.host && !hostReady
        start.hidden = !state.host || state.started
        start.disabled = !me?.ready || !allReady || !approved || !checkedDuration || !prepared
        const progress = historyFor(title)?.positions[episode.season + ':' + episode.episode]
        resume.hidden = start.hidden || !progress || progress.finished || progress.seconds < 1
        if (!resume.hidden) resume.textContent = 'Ab ' + timeLabel(progress.seconds) + ' starten'
        resume.disabled = start.disabled
        retry.hidden = !blocked && !me?.reason
        hide.hidden = !started
        lock.hidden = !state.host
        lock.textContent = state.locked ? 'Alle dürfen steuern' : 'Nur ich darf steuern'
        updateStatus(lobby)
        if (!wasStarted && started) closeMenu()
        if (!started && !lobby.hidden && (!lobby.contains(document.activeElement) ||
            document.activeElement.hidden || document.activeElement.disabled)) {
          focus([ready,start,lock,retry,exit].find(node => !node.hidden && !node.disabled))
        }
        if (!started && lobby.hidden) openMenu()
        const buffer = state.members.some(person => person.online && person.buffering)
        const note = disconnected ? 'Verbindung unterbrochen · Wiedereinstieg läuft' :
          buffer ? 'Eine Quelle lädt. Der Raum wartet …' : notice ||
          (state.locked && !state.host ? 'Nur die gastgebende Person steuert' : '')
        badge.hidden = !lobby.hidden || !note
        badge.textContent = note
      }

      function setPaused() {
        if (!video.paused || session.playing) session.setPlayback(false, true)
      }

      function hasData(recovering = true) {
        if (!session.ready || video.seeking || video.error || !KinoTracks.hasVideo(video)) return false
        if (video.native) return !video.buffering
        if (video.readyState < 3) return false
        if (!recovering) return true
        // A canplay event can refer to a short remnant just before a hole.
        // Require a useful interval at this position before resuming the room.
        const ranges = video.buffered
        if (!ranges?.length) return video.readyState >= 4
        const time = video.currentTime
        const needed = Math.min(.25,Math.max(0,video.duration - time - .05))
        for (let i=0; i<ranges.length; i++) {
          if (ranges.start(i) <= time + .05 && ranges.end(i) >= time + needed) return true
        }
        return false
      }

      function frame() {
        const position = video.currentTime
        if (!prepared || !started || !session.ready || !session.playing || !state.playing ||
            video.paused || video.seeking || video.error || session.seeking() || !Number.isFinite(position) ||
            position < 0 || !Number.isFinite(video.duration) || position >= video.duration) return null
        return {position,rev:state.rev,stamp:performance.now()}
      }

      function stall() {
        if (stalledAt !== null) return
        stalledAt = performance.now()
        // Freeze both fields before entering the RPC queue. A replacement
        // source may still point at zero, so keep only a recent verified frame.
        const here = frame() || lastFrame
        stallPoint = here && here.rev === state.rev && stalledAt - here.stamp < 3000 ?
          {position:here.position, rev:here.rev} : {rev:state.rev}
      }

      function reportBuffer(value) {
        if (!current() || !client.online || pendingBuffer || working || command || performance.now() < retryBufferAt) return
        // This is a sample, never a seek. The server selects the pause point
        // after checking the role, revision and age of the sampled position.
        pendingBuffer = true
        const report = value ? {buffering:true,...stallPoint} : {buffering:false}
        void send('buffer', report).then(ok => {
          if (!ok) retryBufferAt = performance.now() + 850
        }).finally(() => { pendingBuffer = false })
      }

      function apply() {
        if (!current()) return
        const lost = Date.now() - lastSeen > 5500
        if (lost !== disconnected) { disconnected = lost; refresh() }
        const me = member(state)
        const loaded = hasData(!prepared || stalledAt !== null || pendingBuffer || me?.buffering)
        if (!prepared && !blocked && loaded) playable()
        if (loaded && !lost && !document.hidden) lastFrame = frame()
        // The server can pause at a recently stalled frame. Only a separate
        // host gesture may override a pending load with a seek.
        const bufferPause = observed.playing && !state.playing && state.members.some(person=>person.buffering)
        const jump = observed.rev !== state.rev && observed.started && state.started &&
          !bufferPause && Math.abs(state.position - KinoCore.target(observed,state.at)) > 2
        if (!command && !session.seeking() && (!video.seeking || jump) && !lost && !document.hidden &&
            prepared && started && session.ready) {
          observed = state
          if (jump && Math.abs(state.position-video.currentTime) > .15) {
            session.seekTo(KinoCore.target(state,client.now()),false,true)
            return
          }
        }
        const activeRoom = state.started && me?.ready && !lost && !document.hidden
        const ended = session.ready && (session.finished || video.ended || video.duration - video.currentTime < .05)
        if (activeRoom && !blocked && !loaded && !ended && (approved || me.buffering)) {
          // Keep the original deadline through repeated waiting, seeking and
          // source changes. Drift correction must never create a new seek here.
          if (state.playing || me.buffering) stall()
          if (stalledAt !== null && performance.now() - stalledAt >= 600 && !me.buffering && state.playing) {
            reportBuffer(true)
          }
          if (stalledAt !== null && session.ready && !session.recovering) session.armDeadline(9500)
          if (!state.playing && !me.buffering) setPaused()
          return
        }
        if (loaded && stalledAt !== null) session.clearLoading()
        if (loaded || ended || blocked) stalledAt = stallPoint = null
        if (activeRoom && me.buffering && (blocked || ended || loaded && started)) {
          setPaused()
          if (!command && !working && !pendingBuffer) {
            // Return to the authoritative pause point. If that requires more
            // data, wait for the local seek to finish before clearing our flag.
            if (!blocked && !ended && Math.abs(video.currentTime-state.position) > .12) {
              session.seekTo(state.position,false,true)
              return
            }
            if (!blocked) session.clearLoading()
            reportBuffer(false)
          }
          return
        }
        if (!started || !prepared || document.hidden || lost) {
          timer.hidden = true
          setPaused()
          return
        }
        if (command || pendingBuffer || session.seeking() || video.seeking || !session.ready) return
        const correction = KinoCore.correction(state, client.now(), Number(video.currentTime) || 0)
        if (correction.countdown > 0) {
          const text = String(Math.ceil(correction.countdown))
          if (timer.textContent !== text) timer.textContent = text
          timer.hidden = false
        } else timer.hidden = true
        if (correction.seek || !correction.play && Math.abs(correction.position - video.currentTime) > .15) {
          if (!session.finished || correction.position < video.duration - 1) {
            session.seekTo(correction.position, false, true)
          }
        }
        if (!video.native && Math.abs(video.playbackRate - correction.rate) > .001) {
          try { video.playbackRate = correction.rate } catch {}
        }
        if (!correction.play) setPaused()
        else if (!session.finished && !session.playing) session.setPlayback(true, true)
      }

      function playable() {
        if (!current() || !hasData() || !Number.isFinite(video.duration) || video.duration <= 0) return
        if (pendingBuffer || member(state)?.buffering) setPaused()
        if (stalledAt !== null) session.clearLoading()
        stalledAt = stallPoint = null
        if (prepared) return
        prepared = true
        blocked = false
        session.clearLoading()
        refresh()
        if (member(state)?.ready && (approved || state.started)) void confirm()
        else if (!ready.disabled) focus(ready)
      }

      function loadingMedia() {
        if (!current()) return
        prepared = false
        blocked = false
        checkedDuration = 0
        timer.hidden = true
        // Reconfirm the replacement's duration even if its first frame is
        // already loaded. A successful ready call clears the server flag.
        wait()
        refresh()
      }

      function wait() {
        if (current() && approved && state.started && state.playing) stall()
      }

      function failed() {
        if (!current()) return
        stalledAt = stallPoint = lastFrame = null
        prepared = approved = false
        blocked = true
        void send('ready', {media:state.media, ready:false})
        openMenu()
      }

      function direct(operation, position) {
        if (!current()) return
        if (!canControl()) { openMenu(); return }
        if (operation === 'play' && session.finished) { void send('seek', {position:0}).then(ok => {
          if (ok && current()) void send('play', {position:0})
        }); return }
        void send(operation, {position:Math.max(0, Math.min(video.duration, position))})
      }

      function close() {
        clearInterval(interval)
        if (!video.native) try { video.playbackRate = 1 } catch {}
        if (active === controller) active = null
      }

      async function next(episode) {
        if (!canControl()) { openMenu(); return }
        const media = await guide.media(title, episode)
        if (current() && media) await send('change', {media})
      }

      const interval = setInterval(apply, 125)
      const controller = {
        refresh, close, loadingMedia, failed, wait, direct, next,
        canSave: () => current() && started && checkedDuration > 0,
        show:openMenu, closeMenu, visible:() => !lobby.hidden, isHost:() => state?.host,
        playable,
        key(event, key) {
          if (key === 'Back' || key === 'Escape' || key === 'GoBack' || key === 'BrowserBack') {
            if (lobby.hidden) return false
            if (!closeMenu()) dismiss()
            return true
          }
          if (!lobby.hidden) return Boolean(key?.startsWith('Media'))
          return false
        }
      }
      active = controller
      openMenu()
      return controller
    }

    function routeChanged(next) {
      if (next.name === 'room' || next.name === 'player' && next.together === state?.room && next.together) return
      if (client || pending) reset()
    }

    return {hub, attach, dismiss, reset, routeChanged, opening: () => Boolean(opening),
      start:(title,episode) => open({op:'create',mode:'watch'}, {title,episode}),
      match:() => open({op:'create',mode:'match'})}
  }

  window.KinoTVParty = {create}
})()
