/* Shared by kiosk and admin: translations, API helper, formatting. */
export const DICT = {
  en: {
    employee: 'Employee', visitor: 'Visitor', employees: 'Employees', visitors: 'Visitors',
    tileEmpTitle: "I'm an employee", tileEmpSub: 'Check in or out', tileVisTitle: "I'm a visitor", tileVisSub: 'Sign in or sign out',
    onSite: 'on site', back: 'Back', home: 'Home', search: 'Search your name…', whoAreYou: 'Who are you?',
    checkIn: 'Check in', checkOut: 'Check out', hello: 'Hello, {name}', since: 'In since {time}', notIn: 'Not checked in',
    tapToConfirm: 'Tap to confirm', cancel: 'Cancel', undo: 'Oops, undo', yourName: 'Your name', company: 'Company',
    whoVisit: 'Who are you here to see?', signIn: 'Sign in', signOut: 'Sign out', visitorOut: 'I am leaving',
    noVisitors: 'No visitors on site right now.', noEmployees: 'No employees yet. Ask an admin to add names.',
    noMatch: 'No match', youAreIn: "You're checked in", youAreOut: "You're checked out", see: 'See you soon!',
    goodbye: 'Have a great day!', worked: 'You were here {dur}', stayed: 'Visit lasted {dur}', welcome: 'Welcome, {name}!',
    thanks: 'Thank you, {name}', visitingLine: 'Visiting {host}', admin: 'Admin',
    dashboard: 'Dashboard', timesheets: 'Timesheets', reports: 'Reports', settings: 'Settings', logout: 'Sign out',
    signInAdmin: 'Admin sign-in', enterPin: 'Enter your PIN', setupTitle: 'Welcome! Create an admin PIN', setupSub: 'Use 4 to 12 digits. You will need it to open the admin panel.',
    createPin: 'Create PIN', login: 'Sign in', today: 'Today', thisWeek: 'This week', lastWeek: 'Last week', thisMonth: 'This month', lastMonth: 'Last month', custom: 'Custom',
    from: 'From', to: 'To', type: 'Type', all: 'All', searchText: 'Search', onSiteNow: 'On site now', hoursWeek: 'Hours this week', visitsToday: 'Visits today',
    hoursPerDay: 'Hours per day (employees)', visitsPerDay: 'Visitors per day', arrivals: 'Arrivals by hour', topCompanies: 'Top visitor companies',
    name: 'Name', host: 'Visiting', checkInAt: 'In', checkOutAt: 'Out', duration: 'Duration', actions: 'Actions', note: 'Note',
    stillIn: 'Still in', missed: 'Missed check-out', edit: 'Edit', delete: 'Delete', save: 'Save', add: 'Add', addEntry: 'Add entry', editEntry: 'Edit entry',
    confirmDelete: 'Delete this entry? This cannot be undone.', checkoutNow: 'Check out now', nobody: 'Nobody here right now', nothing: 'Nothing for this period',
    exportCsv: 'Export CSV', exportSummary: 'Export summary', print: 'Print / PDF', summaryEmp: 'Hours per employee', summaryVis: 'Visits per company',
    days: 'Days', totalHours: 'Total hours', avgDay: 'Avg / day', visits: 'Visits', total: 'Total', avgVisit: 'Avg visit', entries: 'entries',
    addEmployees: 'Add employees', addEmployeesHelp: 'One name per line (or separated by commas).', namesPlaceholder: 'Marie Tremblay\nJean Gagnon', active: 'Active', archived: 'Archived',
    rename: 'Rename', archive: 'Archive', restore: 'Restore', status: 'Status', in: 'In', out: 'Out',
    companyName: 'Business name', autoClose: 'Close forgotten check-ins after (hours)', changePin: 'Change PIN', currentPin: 'Current PIN', newPin: 'New PIN',
    saved: 'Saved', deleted: 'Deleted', failed: 'Something went wrong', kioskLink: 'Open kiosk', pickEmployee: 'Choose an employee',
    hrs: 'h', min: 'min', refresh: 'Refresh', range: 'Period', kioskHelp: 'Kiosk screen for the tablet', hoursShort: 'h',
  },
  fr: {
    employee: 'Employé', visitor: 'Visiteur', employees: 'Employés', visitors: 'Visiteurs',
    tileEmpTitle: 'Je suis employé', tileEmpSub: "Arrivée ou départ", tileVisTitle: 'Je suis visiteur', tileVisSub: "S'inscrire ou partir",
    onSite: 'sur place', back: 'Retour', home: 'Accueil', search: 'Cherchez votre nom…', whoAreYou: 'Qui êtes-vous ?',
    checkIn: 'Arrivée', checkOut: 'Départ', hello: 'Bonjour, {name}', since: 'Arrivé à {time}', notIn: 'Pas encore arrivé',
    tapToConfirm: 'Touchez pour confirmer', cancel: 'Annuler', undo: 'Oups, annuler', yourName: 'Votre nom', company: 'Entreprise',
    whoVisit: 'Qui venez-vous voir ?', signIn: "M'inscrire", signOut: 'Me déconnecter', visitorOut: 'Je pars',
    noVisitors: 'Aucun visiteur sur place.', noEmployees: "Aucun employé. Demandez à un administrateur d'ajouter des noms.",
    noMatch: 'Aucun résultat', youAreIn: 'Arrivée enregistrée', youAreOut: 'Départ enregistré', see: 'Bonne journée !',
    goodbye: 'À la prochaine !', worked: 'Vous étiez ici {dur}', stayed: 'Visite de {dur}', welcome: 'Bienvenue, {name} !',
    thanks: 'Merci, {name}', visitingLine: 'Visite chez {host}', admin: 'Admin',
    dashboard: 'Tableau de bord', timesheets: 'Feuilles de temps', reports: 'Rapports', settings: 'Réglages', logout: 'Quitter',
    signInAdmin: 'Connexion admin', enterPin: 'Entrez votre NIP', setupTitle: 'Bienvenue ! Créez un NIP admin', setupSub: 'De 4 à 12 chiffres. Il sera requis pour ouvrir le panneau admin.',
    createPin: 'Créer le NIP', login: 'Connexion', today: "Aujourd'hui", thisWeek: 'Cette semaine', lastWeek: 'Semaine passée', thisMonth: 'Ce mois-ci', lastMonth: 'Mois passé', custom: 'Personnalisé',
    from: 'Du', to: 'Au', type: 'Type', all: 'Tous', searchText: 'Recherche', onSiteNow: 'Sur place', hoursWeek: 'Heures cette semaine', visitsToday: "Visites aujourd'hui",
    hoursPerDay: 'Heures par jour (employés)', visitsPerDay: 'Visiteurs par jour', arrivals: 'Arrivées par heure', topCompanies: 'Principales entreprises visiteuses',
    name: 'Nom', host: 'Visite', checkInAt: 'Arrivée', checkOutAt: 'Départ', duration: 'Durée', actions: 'Actions', note: 'Note',
    stillIn: 'Encore là', missed: 'Départ oublié', edit: 'Modifier', delete: 'Supprimer', save: 'Enregistrer', add: 'Ajouter', addEntry: 'Ajouter une entrée', editEntry: "Modifier l'entrée",
    confirmDelete: 'Supprimer cette entrée ? Action irréversible.', checkoutNow: 'Départ maintenant', nobody: 'Personne pour le moment', nothing: 'Rien pour cette période',
    exportCsv: 'Exporter CSV', exportSummary: 'Exporter le sommaire', print: 'Imprimer / PDF', summaryEmp: 'Heures par employé', summaryVis: 'Visites par entreprise',
    days: 'Jours', totalHours: 'Total heures', avgDay: 'Moy. / jour', visits: 'Visites', total: 'Total', avgVisit: 'Moy. visite', entries: 'entrées',
    addEmployees: 'Ajouter des employés', addEmployeesHelp: 'Un nom par ligne (ou séparés par des virgules).', namesPlaceholder: 'Marie Tremblay\nJean Gagnon', active: 'Actifs', archived: 'Archivés',
    rename: 'Renommer', archive: 'Archiver', restore: 'Restaurer', status: 'Statut', in: 'Présent', out: 'Absent',
    companyName: "Nom de l'entreprise", autoClose: 'Fermer les arrivées oubliées après (heures)', changePin: 'Changer le NIP', currentPin: 'NIP actuel', newPin: 'Nouveau NIP',
    saved: 'Enregistré', deleted: 'Supprimé', failed: "Une erreur s'est produite", kioskLink: 'Ouvrir la borne', pickEmployee: 'Choisissez un employé',
    hrs: 'h', min: 'min', refresh: 'Actualiser', range: 'Période', kioskHelp: 'Écran de la tablette', hoursShort: 'h',
  },
};

let lang = localStorage.getItem('ts_lang') || (navigator.language || 'en').slice(0, 2);
if (!DICT[lang]) lang = 'en';
export const getLang = () => lang;
export const setLang = (l) => { lang = l; localStorage.setItem('ts_lang', l); };
export const t = (k, vars = {}) => (DICT[lang][k] ?? DICT.en[k] ?? k).replace(/\{(\w+)\}/g, (_, v) => vars[v] ?? '');
export const locale = () => (lang === 'fr' ? 'fr-CA' : 'en-CA');

export async function api(url, method = 'GET', body) {
  const res = await fetch(url, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) { const e = new Error(data.error || t('failed')); e.status = res.status; throw e; }
  return data;
}

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const fmtTime = (ms) => new Date(ms).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' });
export const fmtDate = (ms) => new Date(ms).toLocaleDateString(locale(), { year: 'numeric', month: 'short', day: 'numeric' });
export const fmtDateTime = (ms) => `${fmtDate(ms)} ${fmtTime(ms)}`;
export function fmtDur(ms) {
  const m = Math.max(0, Math.round(ms / 60000));
  const h = Math.floor(m / 60);
  return h ? `${h} ${t('hrs')} ${String(m % 60).padStart(2, '0')}` : `${m} ${t('min')}`;
}
export const hours = (ms) => ms / 3600000;
export const fmtH = (ms) => hours(ms).toFixed(2);
export const initials = (n) => n.split(' ').filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('');
export const colorFor = (n) => { let h = 0; for (const c of n) h = (h * 31 + c.charCodeAt(0)) % 360; return `hsl(${h} 62% 48%)`; };

export const dayStart = (d) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x.getTime(); };
export const dayKey = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
