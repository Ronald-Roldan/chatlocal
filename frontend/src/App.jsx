import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import './App.css'

const API = '/api'
const TOKEN_KEY = 'asistente-chat-token'
const USER_KEY = 'asistente-chat-user'

async function request(path, options = {}) {
  const token = sessionStorage.getItem(TOKEN_KEY)
  const response = await fetch(API + path, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
      ...(options.headers || {}),
    },
  })
  const data = await response.json().catch(() => ({}))
  if (!response.ok) {
    const error = new Error(data.message || 'No se pudo completar la solicitud')
    error.status = response.status
    throw error
  }
  return data
}

function Avatar({ name, avatarUrl, online = false, small = false }) {
  const initials = (name || '?').split(' ').map((part) => part[0]).join('').slice(0, 2).toUpperCase()
  return <span className={'avatar ' + (small ? 'avatar-small' : '')}><span className="avatar-fallback">{initials}</span>{avatarUrl && <img src={avatarUrl} alt="" onError={(event) => { event.currentTarget.style.display = 'none' }} />}{online && <i className="online-dot" />}</span>
}

function AuthScreen({ onAuthenticated }) {
  const [mode, setMode] = useState('login')
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [code, setCode] = useState('')
  const [needsVerification, setNeedsVerification] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const submit = async (event) => {
    event.preventDefault()
    setError('')
    setNotice('')
    setBusy(true)
    try {
      if (needsVerification) {
        await request('/auth/verify-email', { method: 'POST', body: JSON.stringify({ email, code }) })
        setNeedsVerification(false)
        setCode('')
        setMode('login')
        setNotice('Correo verificado. Ya puedes iniciar sesión.')
      } else if (mode === 'forgot') {
        await request('/auth/forgot-password', { method: 'POST', body: JSON.stringify({ email }) })
        setMode('reset')
        setNotice('Si el correo está registrado, recibirás un código para recuperar tu contraseña.')
      } else if (mode === 'reset') {
        await request('/auth/reset-password', { method: 'POST', body: JSON.stringify({ email, code, password }) })
        setMode('login')
        setCode('')
        setPassword('')
        setNotice('Contraseña actualizada. Ya puedes iniciar sesión.')
      } else if (mode === 'register') {
        await request('/auth/register', { method: 'POST', body: JSON.stringify({ name, email, password }) })
        setNeedsVerification(true)
        setNotice('Te enviamos un código de 6 dígitos a tu correo.')
      } else {
        const data = await request('/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) })
        sessionStorage.setItem(TOKEN_KEY, data.accessToken)
        sessionStorage.setItem(USER_KEY, JSON.stringify(data.user))
        onAuthenticated(data.user)
      }
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="auth-shell">
      <section className="auth-visual">
        <p className="eyebrow">ESPACIO PRIVADO</p>
        <h1>Bienvenido</h1>
        <div className="visual-glow glow-one" />
        <div className="visual-glow glow-two" />
        <div className="visual-orbit orbit-one" />
        <div className="visual-orbit orbit-two" />
        <div className="visual-spark spark-one" />
        <div className="visual-spark spark-two" />
      </section>
      <section className="auth-panel">
        <div className="auth-card">
          <p className="eyebrow">{needsVerification ? 'UN PASO MÁS' : mode === 'login' ? 'BIENVENIDO DE NUEVO' : mode === 'register' ? 'CREA TU CUENTA' : 'RECUPERA EL ACCESO'}</p>
          <h2>{needsVerification ? 'Verifica tu correo' : mode === 'login' ? 'Inicia sesión' : mode === 'register' ? 'Empieza a conversar' : mode === 'forgot' ? 'Recupera tu contraseña' : 'Crea una contraseña nueva'}</h2>
          <p className="auth-subtitle">{needsVerification ? `Enviamos un código a ${email}` : mode === 'login' ? 'Accede a tus conversaciones.' : mode === 'register' ? 'Crea tu cuenta para entrar al chat.' : mode === 'forgot' ? 'Te enviaremos un código de 6 dígitos a tu correo.' : 'Escribe el código recibido y una contraseña nueva.'}</p>
          {error && <div className="form-alert error">{error}</div>}
          {notice && <div className="form-alert success">{notice}</div>}
          <form onSubmit={submit}>
            {needsVerification ? (
              <label>Código de verificación<input type="text" value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))} placeholder="000000" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" minLength="6" maxLength="6" required /></label>
            ) : mode === 'forgot' ? <label>Correo electrónico<input type="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="tu@correo.com" autoComplete="email" required /></label> : <>
              {mode === 'register' && <label>Nombre<input type="text" value={name} onChange={(event) => setName(event.target.value)} placeholder="Tu nombre" autoComplete="name" minLength="2" maxLength="80" required /></label>}
              <label>Correo electrónico<input type="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="tu@correo.com" autoComplete="email" required /></label>
              {mode === 'reset' && <label>Código de recuperación<input type="text" value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))} placeholder="000000" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" minLength="6" maxLength="6" required /></label>}
              <label>Contraseña<div className="password-field"><input type={showPassword ? 'text' : 'password'} value={password} onChange={(event) => setPassword(event.target.value)} placeholder="Mínimo 12 caracteres" autoComplete={mode === 'login' ? 'current-password' : 'new-password'} minLength="12" required /><button type="button" className="password-toggle" onClick={() => setShowPassword((current) => !current)} aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'} title={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}>{showPassword ? '◉' : '◌'}</button></div></label>
            </>}
            <button className="primary-button" disabled={busy} type="submit">{busy ? 'Procesando…' : needsVerification ? 'Verificar correo' : mode === 'login' ? 'Entrar' : mode === 'register' ? 'Crear cuenta' : mode === 'forgot' ? 'Enviar código' : 'Cambiar contraseña'}</button>
          </form>
          {mode === 'login' && <button className="text-button recovery-link" onClick={() => { setMode('forgot'); setError(''); setNotice('') }}>¿Olvidaste tu contraseña?</button>}
          {needsVerification || mode === 'forgot' || mode === 'reset' ? <button className="text-button" onClick={() => { setNeedsVerification(false); setMode('login'); setCode(''); setPassword(''); setNotice(''); setError('') }}>Volver al acceso</button> : <p className="auth-switch">{mode === 'login' ? '¿Aún no tienes una cuenta?' : '¿Ya tienes una cuenta?'} <button className="text-button" onClick={() => { setMode(mode === 'login' ? 'register' : 'login'); setError(''); setNotice('') }}>{mode === 'login' ? 'Registrarte' : 'Iniciar sesión'}</button></p>}
        </div>
      </section>
    </main>
  )
}

function ChatScreen({ user, onLogout, onUserUpdated }) {
  const [contacts, setContacts] = useState([])
  const [search, setSearch] = useState('')
  const [selected, setSelected] = useState(null)
  const [messages, setMessages] = useState([])
  const [draft, setDraft] = useState('')
  const [typing, setTyping] = useState(false)
  const [connected, setConnected] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [headerSearchOpen, setHeaderSearchOpen] = useState(false)
  const [showMenu, setShowMenu] = useState(false)
  const [profileTarget, setProfileTarget] = useState(null)
  const [muted, setMuted] = useState(false)
  const [pinnedMessageIds, setPinnedMessageIds] = useState([])
  const [pinningMessageId, setPinningMessageId] = useState(null)
  const [showPinnedMessages, setShowPinnedMessages] = useState(false)
  const [showEmoji, setShowEmoji] = useState(false)
  const [avatarBusy, setAvatarBusy] = useState(false)
  const socketRef = useRef(null)
  const typingTimer = useRef(null)
  const messageAreaRef = useRef(null)
  const messagesEnd = useRef(null)
  const searchInputRef = useRef(null)
  const messageRefs = useRef(new Map())

  const loadConversation = useCallback(async (contact) => {
    setSelected(contact)
    setProfileTarget(null)
    setShowMenu(false)
    setPinnedMessageIds([])
    setPinningMessageId(null)
    setShowPinnedMessages(false)
    setLoading(true)
    setError('')
    try {
      const [data, pins] = await Promise.all([
        request('/chat/messages?with=' + encodeURIComponent(contact.email) + '&limit=100'),
        request('/chat/pins?with=' + encodeURIComponent(contact.email)),
      ])
      setMessages(data.messages)
      setPinnedMessageIds(pins.pinnedMessageIds)
    } catch (requestError) { setError(requestError.message) }
    finally { setLoading(false) }
  }, [])
  const loadContacts = useCallback(async (query = '') => {
    try {
      const data = await request('/chat/users?search=' + encodeURIComponent(query))
      setContacts(data.users)
      if (!selected && data.users[0]) loadConversation(data.users[0])
    } catch (requestError) { setError(requestError.message) }
  }, [loadConversation, selected])

  useEffect(() => {
    const timer = setTimeout(() => loadContacts(search), 250)
    return () => clearTimeout(timer)
  }, [loadContacts, search])
  const selectedId = selected?.id
  const selectedEmail = selected?.email
  useEffect(() => {
    const token = sessionStorage.getItem(TOKEN_KEY)
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
    const socket = new WebSocket(protocol + '//' + window.location.host + '/ws/chat?token=' + encodeURIComponent(token))
    socketRef.current = socket
    socket.onopen = () => setConnected(true)
    socket.onclose = () => setConnected(false)
    socket.onerror = () => setConnected(false)
    socket.onmessage = (event) => {
      const data = JSON.parse(event.data)
      if (data.type === 'typing' && selectedEmail === data.from.email) setTyping(data.isTyping)
      if (data.type === 'message') {
        const message = data.message
        if (selectedId && (message.senderId === selectedId || message.recipientId === selectedId)) {
          setMessages((current) => current.some((item) => item.id === message.id) ? current.map((item) => item.id === message.id ? message : item) : [...current, message])
          if (message.recipientId === user.id && message.senderId === selectedId) socket.send(JSON.stringify({ type: 'read', messageId: message.id }))
        }
      }
      if (data.type === 'message_status') setMessages((current) => current.map((item) => item.id === data.message.id ? data.message : item))
    }
    return () => socket.close()
  }, [selectedEmail, selectedId, user.id])
  useEffect(() => { messageAreaRef.current?.scrollTo({ top: messageAreaRef.current.scrollHeight, behavior: 'smooth' }) }, [messages, typing])

  const sendTyping = (isTyping) => {
    if (!selected || socketRef.current?.readyState !== WebSocket.OPEN) return
    socketRef.current.send(JSON.stringify({ type: 'typing', to: selected.email, isTyping }))
  }
  const sendMessage = (event) => {
    event.preventDefault()
    const body = draft.trim()
    if (!body || !selected || socketRef.current?.readyState !== WebSocket.OPEN) return
    socketRef.current.send(JSON.stringify({ type: 'message', to: selected.email, body }))
    setDraft('')
    sendTyping(false)
  }
  const onDraftChange = (event) => {
    setDraft(event.target.value)
    sendTyping(true)
    clearTimeout(typingTimer.current)
    typingTimer.current = setTimeout(() => sendTyping(false), 900)
  }
  const focusSearch = () => {
    searchInputRef.current?.focus()
  }
  const addEmoji = (emoji) => {
    setDraft((current) => current + emoji)
    setShowEmoji(false)
  }
  const changeAvatar = (event) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setError('La foto debe ser JPG, PNG o WebP.')
      return
    }
    if (file.size > 1_500_000) {
      setError('La foto no puede superar 1.5 MB.')
      return
    }
    const reader = new FileReader()
    reader.onload = async () => {
      setAvatarBusy(true)
      setError('')
      try {
        const data = await request('/auth/profile', { method: 'PATCH', body: JSON.stringify({ avatarUrl: reader.result }) })
        sessionStorage.setItem(USER_KEY, JSON.stringify(data.user))
        onUserUpdated(data.user)
        setProfileTarget(data.user)
      } catch (requestError) {
        setError(requestError.message)
      } finally {
        setAvatarBusy(false)
      }
    }
    reader.onerror = () => setError('No se pudo leer la foto.')
    reader.readAsDataURL(file)
  }
  const scrollToMessage = (messageId) => {
    const area = messageAreaRef.current
    const message = messageRefs.current.get(messageId)
    if (!area || !message) return
    const top = Math.max(0, message.offsetTop - (area.clientHeight - message.offsetHeight) / 2)
    area.scrollTo({ top, behavior: 'smooth' })
  }
  const togglePinnedMessage = async (messageId) => {
    if (!selected || pinningMessageId) return
    const isPinned = pinnedMessageIds.includes(messageId)
    setPinningMessageId(messageId)
    try {
      await request('/chat/messages/' + encodeURIComponent(messageId) + '/pin', { method: isPinned ? 'DELETE' : 'POST' })
      setPinnedMessageIds((current) => isPinned ? current.filter((id) => id !== messageId) : [...current, messageId])
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      setPinningMessageId(null)
    }
  }
  const lastMessage = useMemo(() => {
    const result = new Map()
    messages.forEach((message) => result.set(message.senderId === user.id ? selected?.id : message.senderId, message))
    return result
  }, [messages, selected?.id, user.id])

  return (
    <main className="chat-shell">
      <aside className="sidebar">
        <div className="sidebar-top">
          <div className="brand"><span>Conversaciones</span></div>
          <div className="profile-row">
            <button className="profile-summary" type="button" onClick={() => setProfileTarget(user)} title="Ver mi perfil">
              <Avatar name={user.name} avatarUrl={user.avatarUrl} online />
              <span><strong>{user.name}</strong><small>Disponible</small></span>
            </button>
            <button className="icon-button" onClick={onLogout} title="Cerrar sesión">↪</button>
          </div>
          <div className="search-box"><span>⌕</span><input ref={searchInputRef} value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Buscar personas" /></div>
        </div>
        <div className="contact-heading"><span>Conversaciones</span><button className="new-chat" onClick={focusSearch} title="Buscar una conversación">＋</button></div>
        <div className="contact-list">
          {contacts.map((contact) => {
            const preview = lastMessage.get(contact.id)
            return <button key={contact.id} className={'contact ' + (selected?.id === contact.id ? 'active' : '')} onClick={() => loadConversation(contact)}>
              <Avatar name={contact.name} avatarUrl={contact.avatarUrl} online small />
              <span className="contact-info"><strong>{contact.name}</strong><small>{preview?.body || contact.email}</small></span>
              {preview && <time>{new Date(preview.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</time>}
            </button>
          })}
          {!contacts.length && <div className="empty-list">No hay usuarios verificados todavía.</div>}
        </div>
      </aside>
      <section className="conversation">
        {selected ? <>
          <header className="conversation-header">
            <button className="back-button" onClick={() => setSelected(null)} title="Volver a conversaciones">‹</button>
            <button className="conversation-identity" type="button" onClick={() => setProfileTarget(selected)} title={`Ver perfil de ${selected.name}`}>
              <Avatar name={selected.name} avatarUrl={selected.avatarUrl} online small />
              <span><h2>{selected.name}</h2><small className={connected ? 'status-online' : ''}><i />{connected ? 'En línea' : 'Conectando…'}</small></span>
            </button>
            {headerSearchOpen && <div className="header-search"><span>⌕</span><input autoFocus value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Buscar conversación" aria-label="Buscar conversación" />{search && contacts.length > 0 && <div className="header-results">{contacts.slice(0, 4).map((contact) => <button key={contact.id} onClick={() => { setHeaderSearchOpen(false); setSearch(''); loadConversation(contact) }}><Avatar name={contact.name} avatarUrl={contact.avatarUrl} small /><span>{contact.name}<small>{contact.email}</small></span></button>)}</div>}</div>}
            <div className="header-actions">
              <button className={'icon-button ' + (headerSearchOpen ? 'active' : '')} onClick={() => setHeaderSearchOpen((current) => !current)} title="Buscar conversación" aria-label="Buscar conversación">⌕</button>
              {pinnedMessageIds.length > 0 && <button className={'icon-button pinned-jump ' + (showPinnedMessages ? 'active' : '')} onClick={() => setShowPinnedMessages((current) => !current)} title="Ver mensajes fijados" aria-label="Ver mensajes fijados">📌 {pinnedMessageIds.length}</button>}
              <button className={'icon-button ' + (showMenu ? 'active' : '')} onClick={() => setShowMenu((current) => !current)} title="Más opciones" aria-expanded={showMenu}>•••</button>
              {showMenu && <div className="header-menu"><button onClick={() => { setShowMenu(false); setProfileTarget(selected) }}>Ver perfil de {selected.name}</button><button onClick={() => { setMuted((current) => !current); setShowMenu(false) }}>{muted ? 'Activar notificaciones' : 'Silenciar notificaciones'}</button></div>}
              {showPinnedMessages && <div className="pinned-messages-panel"><div className="pinned-panel-heading"><strong>Mensajes fijados</strong><span>{pinnedMessageIds.length}</span></div>{messages.filter((message) => pinnedMessageIds.includes(message.id)).map((message) => <button key={message.id} className="pinned-message-item" onClick={() => { scrollToMessage(message.id); setShowPinnedMessages(false) }}><span>{message.senderId === user.id ? 'Tú' : selected.name}</span><p>{message.body}</p><time>{new Date(message.sentAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</time></button>)}</div>}
            </div>
          </header>
          <div className="message-area" ref={messageAreaRef}>
            <div className="day-divider"><span>Hoy</span></div>
            {loading && <div className="loading">Cargando conversación…</div>}
            {!loading && !messages.length && <div className="empty-conversation"><div className="empty-icon" /><strong>Empieza la conversación</strong><span>Los mensajes con {selected.name} aparecerán aquí.</span></div>}
            {messages.map((message) => {
              const own = message.senderId === user.id
              const isPinned = pinnedMessageIds.includes(message.id)
              return <div key={message.id} ref={(node) => { if (node) messageRefs.current.set(message.id, node); else messageRefs.current.delete(message.id) }} className={'message-row ' + (own ? 'own' : '')}><div className="message-stack"><button type="button" className={'message-pin-button ' + (isPinned ? 'active' : '')} onClick={() => togglePinnedMessage(message.id)} disabled={pinningMessageId === message.id} title={isPinned ? 'Desfijar mensaje' : 'Fijar mensaje'} aria-label={isPinned ? 'Desfijar mensaje' : 'Fijar mensaje'}>{isPinned ? '📌 Fijado' : '📌 Fijar'}</button><div className={'bubble ' + (own ? 'bubble-own' : '')}><p>{message.body}</p><footer><time>{new Date(message.sentAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</time>{own && <span className={'ticks ' + (message.status === 'read' ? 'read' : '')}>{message.status === 'sent' ? '✓' : '✓✓'}</span>}</footer></div>{isPinned && <span className="pinned-message-label">Mensaje fijado</span>}</div></div>
            })}
            {typing && <div className="typing"><i /><i /><i /> <span>{selected.name} está escribiendo</span></div>}
            <div ref={messagesEnd} />
          </div>
          <form className="composer" onSubmit={sendMessage}>
            {showEmoji && <div className="emoji-panel">{['👍', '😊', '😂', '❤️', '🎉', '👏', '😮', '🙏'].map((emoji) => <button type="button" key={emoji} onClick={() => addEmoji(emoji)}>{emoji}</button>)}</div>}
            <button type="button" className={'attach-button ' + (showEmoji ? 'active' : '')} onClick={() => setShowEmoji((current) => !current)} title="Añadir emoji">＋</button>
            <input value={draft} onChange={onDraftChange} placeholder="Escribe un mensaje…" />
            <button type="submit" className="send-button" disabled={!draft.trim() || !connected} title={connected ? 'Enviar mensaje' : 'Conectando…'}>↑</button>
          </form>
        </> : <div className="no-selection"><div className="no-selection-icon">✦</div><h2>Tu espacio de conversación</h2><p>Selecciona una persona para empezar a conversar.</p></div>}
      </section>
      {profileTarget && <div className="profile-overlay" onMouseDown={() => setProfileTarget(null)}>
        <section className="profile-modal" role="dialog" aria-modal="true" aria-labelledby="profile-title" onMouseDown={(event) => event.stopPropagation()}>
          <button className="profile-close profile-modal-close" onClick={() => setProfileTarget(null)} title="Cerrar perfil">×</button>
          <div className="profile-hero"><Avatar name={profileTarget.name} avatarUrl={profileTarget.avatarUrl} online /><div><p className="eyebrow">PERFIL DE USUARIO</p><h2 id="profile-title">{profileTarget.name}</h2><span className="profile-status"><i />Disponible</span></div></div>
          {profileTarget.id === user.id && <label className="profile-photo-picker">{avatarBusy ? 'Guardando foto…' : 'Cambiar foto de perfil'}<input type="file" accept="image/jpeg,image/png,image/webp" onChange={changeAvatar} disabled={avatarBusy} /></label>}
          <div className="profile-details"><div><span>Correo electrónico</span><strong>{profileTarget.email}</strong></div></div>
        </section>
      </div>}
      {error && <div className="toast-error">{error}</div>}
    </main>
  )
}

function App() {
  const [user, setUser] = useState(() => JSON.parse(sessionStorage.getItem(USER_KEY) || 'null'))
  const userId = user?.id
  useEffect(() => {
    if (!userId) return
    request('/auth/me').then((data) => {
      sessionStorage.setItem(USER_KEY, JSON.stringify(data.user))
      setUser(data.user)
    }).catch(() => {})
  }, [userId])
  const logout = async () => {
    try { await request('/auth/logout', { method: 'POST' }) } catch { /* La sesión local se limpia igualmente. */ }
    sessionStorage.removeItem(TOKEN_KEY)
    sessionStorage.removeItem(USER_KEY)
    setUser(null)
  }
  return user ? <ChatScreen user={user} onLogout={logout} onUserUpdated={setUser} /> : <AuthScreen onAuthenticated={setUser} />
}

export default App
