import React, { useEffect, useRef, useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, StyleSheet, Alert, FlatList, ActivityIndicator, ScrollView, Platform, StatusBar,
  KeyboardAvoidingView, RefreshControl, Switch, Image, Modal, Animated, Dimensions, Linking } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import DateTimePicker from '@react-native-community/datetimepicker';
import * as ImagePicker from 'expo-image-picker';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { CameraView, useCameraPermissions } from 'expo-camera';
import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import * as SecureStore from 'expo-secure-store';
import * as WebBrowser from 'expo-web-browser';
import * as Google from 'expo-auth-session/providers/google';
import Constants from 'expo-constants';

WebBrowser.maybeCompleteAuthSession();

// Server address: set EXPO_PUBLIC_API_URL in eas.json for Play Store / App Store builds; in local testing, auto-detects Expo Go host or uses saved Server settings.
const PROD_API = (process.env.EXPO_PUBLIC_API_URL || '').trim().replace(/\/+$/, '');
const DEFAULT_API = PROD_API || 'http://192.168.1.65:3000/api';
// Google sign-in (optional): paste OAuth client IDs from Google Cloud Console. Leave empty to show a "not set up" message.
const GOOGLE = { webClientId: '', androidClientId: '', iosClientId: '' };
const TASK = 'hrms-live-tracking';
const C = { brand: '#1f43b3', dark: '#0f1d57', ink: '#142033', muted: '#5d6b7e', line: '#dfe5ec', bg: '#f1f4fa', ok: '#2f8f4e', warn: '#b7791f', bad: '#c2413a', tint: '#e8edfb' };
const TOP = Platform.OS === 'android' ? (StatusBar.currentHeight || 24) + 10 : 56;

const isLanUrl = url => /^https?:\/\/(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/i.test(url || '');
function getExpoApi() {
  try {
    const hostUri = Constants.expoConfig?.hostUri
      || Constants.manifest2?.extra?.expoClient?.hostUri
      || Constants.manifest?.debuggerHost
      || '';
    const host = String(hostUri).split(':')[0].trim();
    if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host) && host !== '127.0.0.1' && host !== '0.0.0.0') {
      return `http://${host}:3000/api`;
    }
  } catch (e) {}
  return null;
}
async function fetchTimeout(url, opts = {}, ms = 12000) {
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), ms) : null;
  try {
    return await fetch(url, ctrl ? { ...opts, signal: ctrl.signal } : opts);
  } finally {
    if (timer) clearTimeout(timer);
  }
}
async function pingHealth(base, ms = 2000) {
  try { const r = await fetchTimeout(base + '/health', {}, ms); return r.ok; }
  catch (e) { return false; }
}

let API = PROD_API || getExpoApi() || DEFAULT_API, onAuthFail = null;
const STALE_APIS = new Set([
  'http://192.168.1.10:3000/api',
  'http://192.168.1.43:3000/api',
  'http://192.168.1.62:3000/api',
]);
const getApi = async () => {
  if (PROD_API) return PROD_API;
  const expoApi = getExpoApi();
  const saved = await SecureStore.getItemAsync('api');
  if (!saved || STALE_APIS.has(saved)) {
    const next = expoApi || DEFAULT_API;
    if (saved) await SecureStore.setItemAsync('api', next).catch(() => {});
    return next;
  }
  // If the router assigned this computer a new Wi-Fi IP, switch automatically when the old LAN IP stops answering.
  if (expoApi && saved !== expoApi && isLanUrl(saved)) {
    if (await pingHealth(saved, 1500)) return saved;
    if (await pingHealth(expoApi, 2000)) {
      await SecureStore.setItemAsync('api', expoApi).catch(() => {});
      return expoApi;
    }
  }
  return saved;
};

TaskManager.defineTask(TASK, async ({ data, error }) => {
  if (error || !data) return;
  const token = await SecureStore.getItemAsync('t'), base = await getApi();
  const l = data.locations[data.locations.length - 1];
  if (!token || !l) return;
  fetch(base + '/tracking/ping', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
    body: JSON.stringify({ lat: l.coords.latitude, lng: l.coords.longitude }) }).catch(() => {});
});

async function call(path, opts = {}) {
  const token = await SecureStore.getItemAsync('t');
  const ms = opts.body instanceof FormData ? 25000 : 12000;
  const reqOpts = { ...opts, headers: { ...(opts.headers || {}), Authorization: 'Bearer ' + token } };
  let r;
  try { r = await fetchTimeout(API + path, reqOpts, ms); }
  catch (e) {
    const expoApi = getExpoApi();
    if (expoApi && expoApi !== API && isLanUrl(API) && await pingHealth(expoApi, 2000)) {
      API = expoApi;
      await SecureStore.setItemAsync('api', expoApi).catch(() => {});
      try { r = await fetchTimeout(API + path, reqOpts, ms); }
      catch (e2) { throw new Error('Cannot reach the server. Check your WiFi and the server address (Login screen > Server settings).'); }
    } else {
      throw new Error('Cannot reach the server. Check your WiFi and the server address (Login screen > Server settings).');
    }
  }
  let j = {}; try { j = await r.json(); } catch (e) {}
  if (r.status === 401 && token && onAuthFail) onAuthFail();
  if (!r.ok) throw new Error(j.error || (r.status === 404 ? 'This feature is not on your server yet. Stop the backend and start it again (npm start) so the latest version runs.' : `Server problem (${r.status}). Please try again.`));
  return j;
}
const post = (path, body) => call(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

const pad = x => String(x).padStart(2, '0');
const fmtDate = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const fmtTime = iso => (iso ? new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '-');
const fmtDT = iso => (iso ? new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true }) : '-');
const hm = h => { const m = Math.max(0, Math.round(h * 60)); return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`; };
const monthTitle = m => new Date(m + '-01T00:00:00').toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
const shiftMonth = (m, n) => { const [y, mo] = m.split('-').map(Number), d = new Date(y, mo - 1 + n, 1); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; };
// Day colours for the attendance calendar
const DAY = { present: ['#e1f3e8', '#1d6a39'], wfh: ['#d9f0f5', '#0b6c8f'], leave: ['#fbefd5', '#80560b'], absent: ['#fae2df', '#992d27'],
  off: ['#eef1f5', '#7b8798'], holiday: ['#ece6fa', '#5b3fa0'], pending: ['#ffffff', '#0b6c8f'], future: ['#ffffff', '#a3adbb'], na: ['#ffffff', '#c3cad4'] };
const pctColor = p => (p == null ? '#5d6b7e' : p >= 90 ? '#2f8f4e' : p >= 75 ? '#b7791f' : '#c2413a');
const money = n => Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 });
const BADGE = { ok: ['#e1f3e8', '#1d6a39'], warn: ['#fbefd5', '#80560b'], bad: ['#fae2df', '#992d27'], n: ['#e9edf2', '#41506a'] };
const tone = v => (/^(approved|paid|resolved|done|achieved|accepted|joined|selected|available|active|present)$/i.test(v) ? 'ok'
  : /^(pending|in progress|to do|applied|shortlisted|interview scheduled|not started|under repair|medium|wfh)$/i.test(v) ? 'warn'
  : /^(rejected|closed|retired|terminated|high)$/i.test(v) ? 'bad' : 'n');
const MOD_ICON = { announcements: 'megaphone-outline', expenses: 'receipt-outline', helpdesk: 'help-buoy-outline', tasks: 'checkbox-outline', goals: 'flag-outline',
  reviews: 'star-outline', assets: 'laptop-outline', resignations: 'exit-outline', trainings: 'school-outline', checklists: 'list-outline', jobs: 'briefcase-outline',
  shifts: 'time-outline', departments: 'business-outline' };

const absUrl = u => (!u ? null : /^https?:/i.test(u) ? u : API.replace(/\/api\/?$/, '') + u);
function Avatar({ uri, name, size = 64, style }) {
  const [bad, setBad] = useState(false);
  useEffect(() => { setBad(false); }, [uri]);
  const u = absUrl(uri);
  return (
    <View style={[{ width: size, height: size, borderRadius: size / 2, backgroundColor: C.brand, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }, style]}>
      {u && !bad ? <Image source={{ uri: u }} style={{ width: size, height: size }} onError={() => setBad(true)} />
        : <Text style={{ color: '#fff', fontWeight: '800', fontSize: size * 0.4 }}>{(name || 'U').charAt(0).toUpperCase()}</Text>}
    </View>);
}
const PSection = ({ title, right, children }) => (
  <View style={s.psec}><View style={s.pbar}><Text style={s.pbarT}>{title}</Text>{right ? <View style={{ position: 'absolute', right: 10 }}>{right}</View> : null}</View><View style={{ padding: 16, paddingBottom: 4 }}>{children}</View></View>);
const PField = ({ l, v }) => (
  <View style={{ marginBottom: 14 }}><Text style={s.pl}>{l}</Text><Text style={s.pv}>{v == null || v === '' ? '-' : String(v)}</Text></View>);
const cap = v => (v ? String(v).charAt(0).toUpperCase() + String(v).slice(1) : v);

function Badge({ text }) {
  if (!text) return null;
  const [bg, fg] = BADGE[tone(String(text))];
  return <View style={{ backgroundColor: bg, paddingHorizontal: 10, paddingVertical: 3, borderRadius: 12, alignSelf: 'flex-start' }}><Text style={{ color: fg, fontSize: 12, fontWeight: '700' }}>{text}</Text></View>;
}
function Btn({ title, onPress, kind = 'primary', icon, disabled, style }) {
  const bg = kind === 'primary' ? C.brand : kind === 'danger' ? C.bad : kind === 'light' ? '#fff' : 'transparent';
  const fg = kind === 'light' || kind === 'ghost' ? C.brand : '#fff';
  return (
    <TouchableOpacity disabled={disabled} onPress={onPress} activeOpacity={0.85}
      style={[s.btn, { backgroundColor: bg, opacity: disabled ? 0.5 : 1 }, kind === 'ghost' && { borderWidth: 1, borderColor: C.line }, style]}>
      {icon ? <Ionicons name={icon} size={18} color={fg} style={{ marginRight: 8 }} /> : null}
      <Text style={[s.btnT, { color: fg }]}>{title}</Text>
    </TouchableOpacity>);
}
const Input = ({ label, ...p }) => (
  <View style={{ marginBottom: 12 }}>{label ? <Text style={s.label}>{label}</Text> : null}
    <TextInput placeholderTextColor="#8a96a8" style={s.input} {...p} /></View>);
function DateField({ label, value, onChange }) {
  const [show, setShow] = useState(false);
  return (
    <View style={{ marginBottom: 12 }}>{label ? <Text style={s.label}>{label}</Text> : null}
      <TouchableOpacity style={[s.input, { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }]} onPress={() => setShow(true)}>
        <Text style={{ color: value ? C.ink : '#8a96a8', fontSize: 15 }}>{value || 'Select date'}</Text><Ionicons name="calendar-outline" size={18} color={C.muted} />
      </TouchableOpacity>
      {show && <DateTimePicker value={value ? new Date(value + 'T00:00:00') : new Date()} mode="date" display={Platform.OS === 'ios' ? 'inline' : 'default'}
        onChange={(e, d) => { setShow(false); if (d && e.type !== 'dismissed') onChange(fmtDate(d)); }} />}
    </View>);
}
const Chip = ({ label, on, onPress }) => (
  <TouchableOpacity onPress={onPress} style={[s.chip, on && { backgroundColor: C.brand }]}><Text style={{ color: on ? '#fff' : C.brand, fontWeight: '600' }}>{label}</Text></TouchableOpacity>);
const Segment = ({ options, value, onChange }) => (
  <View style={s.segment}>{options.map(([k, l]) => (
    <TouchableOpacity key={k} onPress={() => onChange(k)} style={[s.segItem, value === k && s.segOn]}><Text style={{ color: value === k ? C.brand : C.muted, fontWeight: '700' }}>{l}</Text></TouchableOpacity>))}</View>);
const Empty = ({ text }) => <Text style={{ color: C.muted, textAlign: 'center', marginVertical: 24 }}>{text}</Text>;

function GoogleButton({ onToken, ids }) {
  const [request, response, promptAsync] = Google.useIdTokenAuthRequest({
    webClientId: ids.webClientId || undefined, androidClientId: ids.androidClientId || undefined, iosClientId: ids.iosClientId || undefined });
  useEffect(() => { if (response?.type === 'success') onToken(response.params.id_token); }, [response]);
  return <GoogleLook disabled={!request} onPress={() => promptAsync()} />;
}
const GoogleLook = ({ onPress, disabled }) => (
  <TouchableOpacity style={s.gbtn} disabled={disabled} onPress={onPress} activeOpacity={0.85}>
    <Ionicons name="logo-google" size={18} color="#DB4437" style={{ marginRight: 10 }} /><Text style={{ color: C.ink, fontWeight: '600', fontSize: 15 }}>Continue with Google</Text>
  </TouchableOpacity>);
const googleReadyFor = ids => Platform.OS === 'android' ? !!ids.androidClientId : Platform.OS === 'ios' ? !!ids.iosClientId : !!ids.webClientId;

export default function App() { return <SafeAreaProvider><Main /></SafeAreaProvider>; }
function Main() {
  const ins = useSafeAreaInsets();
  const [ready, setReady] = useState(false), [user, setUser] = useState(null);
  const [email, setEmail] = useState(''), [pw, setPw] = useState(''), [showPw, setShowPw] = useState(false), [loginBusy, setLoginBusy] = useState(false);
  const [serverOpen, setServerOpen] = useState(false), [serverText, setServerText] = useState('');
  const [tab, setTab] = useState('home'), [sub, setSub] = useState('leave'), [refreshing, setRefreshing] = useState(false);
  const [rows, setRows] = useState([]), [cam, setCam] = useState(null), [busy, setBusy] = useState(false), [tracking, setTracking] = useState(false), [bgAsk, setBgAsk] = useState(false);
  const [leaves, setLeaves] = useState([]), [pol, setPol] = useState(null), [ltype, setLtype] = useState(null), [lf, setLf] = useState(''), [lt, setLt] = useState(''), [lr, setLr] = useState('');
  const [wd, setWd] = useState(''), [wr, setWr] = useState(''), [wfhs, setWfhs] = useState([]);
  const [slips, setSlips] = useState([]), [openSlip, setOpenSlip] = useState(null);
  const [mods, setMods] = useState([]), [mn, setMn] = useState(null), [mm, setMm] = useState(null), [mr, setMr] = useState([]), [mf, setMf] = useState(null), [mv, setMv] = useState({});
  const [op, setOp] = useState(''), [np, setNp] = useState('');
  const [att, setAtt] = useState(null), [attErr, setAttErr] = useState(''), [attMonth, setAttMonth] = useState(fmtDate(new Date()).slice(0, 7)), [attDay, setAttDay] = useState(null), [attOpen, setAttOpen] = useState(false);
  const [dash, setDash] = useState(null), [dashErr, setDashErr] = useState(''), [access, setAccess] = useState(null);
  const [drawer, setDrawer] = useState(false), [dq, setDq] = useState(''), [picker, setPicker] = useState(false), [pins, setPins] = useState(null), [counts, setCounts] = useState(null);
  const [myOff, setMyOff] = useState(null), [offBusy, setOffBusy] = useState(false), [prof, setProf] = useState(null), [profErr, setProfErr] = useState(''), [pe, setPe] = useState(false), [pv, setPv] = useState({}), [photoBusy, setPhotoBusy] = useState(false);
  const slide = useRef(new Animated.Value(-340)).current;
  const W = Dimensions.get('window').width, DW = Math.min(330, Math.round(W * 0.84));
  const camRef = useRef(null), pwRef = useRef(null);
  const [perm, askPerm] = useCameraPermissions();

  const now = new Date(), todayStr = fmtDate(now), hr = now.getHours();
  const today = rows.find(r => r.work_date === todayStr);
  const monthPresent = rows.filter(r => r.work_date && r.work_date.startsWith(todayStr.slice(0, 7)) && r.check_in_at).length;
  const curMonth = todayStr.slice(0, 7), isMgr = !!user && ['admin', 'hr', 'manager'].includes(user.role);
  let hoursToday = '-';
  if (today && today.check_in_at) { const mins = Math.max(0, Math.round(((today.check_out_at ? new Date(today.check_out_at) : new Date()) - new Date(today.check_in_at)) / 60000)); hoursToday = `${Math.floor(mins / 60)}h ${mins % 60}m`; }

  // Google client IDs come from the server (.env), so nothing has to be edited in the app; IDs typed in GOOGLE at the top still work as a fallback.
  const [gids, setGids] = useState(GOOGLE);
  async function loadGoogle() {
    try {
      const c = await (await fetchTimeout(API + '/auth/google-config', {}, 5000)).json();
      setGids({ webClientId: c.client_id || GOOGLE.webClientId, androidClientId: c.android_client_id || GOOGLE.androidClientId, iosClientId: c.ios_client_id || GOOGLE.iosClientId });
    } catch (e) {}
  }

  // ---------- session ----------
  useEffect(() => {
    (async () => {
      API = await getApi(); setServerText(API); loadGoogle();
      const t = await SecureStore.getItemAsync('t'), u = await SecureStore.getItemAsync('u');
      if (t && u) { try { setUser(JSON.parse(u)); } catch (e) {} }
      setReady(true);
    })();
    onAuthFail = () => { SecureStore.deleteItemAsync('t'); SecureStore.deleteItemAsync('u'); setUser(null); };
  }, []);
  async function finishLogin(j) { await SecureStore.setItemAsync('t', j.token); await SecureStore.setItemAsync('u', JSON.stringify(j.user)); setUser(j.user); setTab('home'); }
  async function login() {
    if (!email.trim() || !pw) return Alert.alert('Missing details', 'Enter your email and password');
    setLoginBusy(true);
    try {
      const r = await fetchTimeout(API + '/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: email.trim(), password: pw }) }, 12000)
        .catch(() => { throw new Error('Cannot reach the server. Open Server settings below and check the address.'); });
      const j = await r.json(); if (!r.ok) throw new Error(j.error);
      await finishLogin(j);
    } catch (e) { Alert.alert('Login failed', e.message); }
    setLoginBusy(false);
  }
  async function googleLogin(idToken) {
    try {
      const r = await fetchTimeout(API + '/auth/google', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id_token: idToken }) }, 12000)
        .catch(() => { throw new Error('Cannot reach the server.'); });
      const j = await r.json(); if (!r.ok) throw new Error(j.error);
      await finishLogin(j);
    } catch (e) { Alert.alert('Google sign-in failed', e.message); }
  }
  async function saveServer() {
    let v = serverText.trim().replace(/\/+$/, '');
    if (!/^https?:\/\//i.test(v)) v = 'http://' + v;
    if (!/\/api$/i.test(v)) v += '/api';
    API = v; setServerText(v); await SecureStore.setItemAsync('api', v);
    try { const r = await fetchTimeout(v + '/health', {}, 4000); if (!r.ok) throw new Error(); loadGoogle(); Alert.alert('Connected', 'The server replied. You can log in now.'); }
    catch (e) { Alert.alert('Saved, but not reachable', 'The address is saved, but the server did not reply. Check that the backend is running, the firewall allows port 3000, and the phone is on the same WiFi.'); }
  }
  async function logout() { await stopTrack(); await SecureStore.deleteItemAsync('t'); await SecureStore.deleteItemAsync('u'); setUser(null); }

  // ---------- data ----------
  const loadAtt = async m => { try { setAttErr(''); setAtt(await call('/attendance/month?month=' + (m || attMonth))); } catch (e) { setAttErr(e.message); } };
  const loadCounts = async () => { try { setCounts(await call('/home/counts')); } catch (e) {} };
  const loadProfile = async () => { try { setProfErr(''); setProf(await call('/profile')); } catch (e) { setProfErr(e.message); } try { setMyOff(await call('/my-office')); } catch (e) {} };
  const loadDash = async () => { try { setDashErr(''); setDash(await call('/dashboard')); } catch (e) { setDashErr(e.message); } };
  const load = async () => { try { setRows(await call('/attendance/me')); } catch (e) {} loadAtt(); loadCounts(); if (tab === 'dash' && isMgr) loadDash(); };
  const loadPolicy = async () => { try { const p = await call('/policy'); setPol(p); setLtype(c => c || (p.my_balances[0] && p.my_balances[0].id)); } catch (e) {} };
  const loadLeaves = async () => { try { setLeaves(await call('/leaves/me')); } catch (e) {} };
  const loadWfh = async () => { try { setWfhs(await call('/wfh/me')); } catch (e) {} };
  useEffect(() => { if (user) loadAtt(attMonth); }, [user, attMonth]);
  useEffect(() => {
    if (!user) { setProf(null); setPins(null); setCounts(null); setMods([]); return; }
    loadProfile(); call('/m').then(setMods).catch(() => {});
    SecureStore.getItemAsync('pins_' + user.id).then(v => { try { setPins(v ? JSON.parse(v) : null); } catch (e) { setPins(null); } }).catch(() => {});
  }, [user]);
  useEffect(() => { if (user) { load(); if (user.is_field_staff) Location.hasStartedLocationUpdatesAsync(TASK).then(setTracking).catch(() => {}); } }, [user]);
  useEffect(() => {
    if (!user) return;
    if (tab === 'leave') { loadLeaves(); loadPolicy(); loadWfh(); }
    if (tab === 'more') call('/m').then(setMods).catch(() => {});
    if (tab === 'more' || tab === 'home') loadCounts();
    if (tab === 'acct') loadProfile();
    if (tab === 'pay') call('/payslips/me').then(setSlips).catch(() => {});
    if (tab === 'dash' && isMgr) loadDash();
    if (tab === 'acct' && user.role === 'admin') call('/access').then(setAccess).catch(() => {});
  }, [tab, user]);
  async function refresh() { setRefreshing(true); await load(); setRefreshing(false); }

  // ---------- attendance ----------
  async function startFlow(kind) {
    if (!perm?.granted && !(await askPerm()).granted) return Alert.alert('Camera permission is required');
    const fg = await Location.requestForegroundPermissionsAsync();
    if (!fg.granted) return Alert.alert('Location permission is required');
    setCam(kind);
  }
  async function snapAndSubmit() {
    setBusy(true);
    try {
      const photo = await camRef.current.takePictureAsync({ quality: 0.5 });
      if (!photo?.uri) throw new Error('Could not capture the selfie, please try again');
      let pos;
      try {
        pos = await Promise.race([
          Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }),
          new Promise((_, rej) => setTimeout(() => rej(new Error('gps-timeout')), 10000)),
        ]);
      } catch (e) {
        pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }).catch(() => null)
          || await Location.getLastKnownPositionAsync();
      }
      if (!pos) throw new Error('Could not get GPS location. Turn on Location/GPS and try again.');
      const f = new FormData();
      if (Platform.OS === 'web') f.append('selfie', await (await fetch(photo.uri)).blob(), 'selfie.jpg');
      else f.append('selfie', { uri: photo.uri, type: 'image/jpeg', name: 'selfie.jpg' });
      f.append('lat', String(pos.coords.latitude)); f.append('lng', String(pos.coords.longitude));
      f.append('accuracy', String(pos.coords.accuracy)); f.append('mocked', String(!!pos.mocked));
      await call('/attendance/' + cam, { method: 'POST', body: f });
      Alert.alert('Done', cam === 'check-in' ? 'You are checked in.' : 'You are checked out.');
      setCam(null); load();
    } catch (e) { Alert.alert('Attendance failed', e.message); setCam(null); }
    setBusy(false);
  }
  const openDoc = (p, title) => Linking.openURL(API.replace(/\/api\/?$/, '') + p).catch(() => Alert.alert('Could not open ' + title, 'Please check your internet connection and try again.'));
  async function allowBgTrack() {
    setBgAsk(false);
    const fg = await Location.requestForegroundPermissionsAsync();
    if (!fg.granted) return Alert.alert('Location permission is required');
    const bg = await Location.requestBackgroundPermissionsAsync();
    if (!bg.granted) return Alert.alert('Please set location permission to "Allow all the time"');
    await Location.startLocationUpdatesAsync(TASK, { accuracy: Location.Accuracy.Balanced, timeInterval: 60000, distanceInterval: 25,
      foregroundService: { notificationTitle: 'Rudifyy', notificationBody: 'Duty tracking is on' } });
    setTracking(true);
  }
  async function startTrack() {
    const cur = await Location.getBackgroundPermissionsAsync().catch(() => ({ granted: false }));
    if (cur.granted) return allowBgTrack();
    setBgAsk(true);
  }
  async function stopTrack() {
    if (await Location.hasStartedLocationUpdatesAsync(TASK).catch(() => false)) await Location.stopLocationUpdatesAsync(TASK);
    setTracking(false);
  }

  // ---------- leave / wfh / password ----------
  async function applyLeave() {
    if (!lf || !lt) return Alert.alert('Select dates', 'Choose the first and last day of your leave');
    try { await post('/leaves', { from_date: lf, to_date: lt, reason: lr, leave_type_id: ltype }); setLf(''); setLt(''); setLr(''); loadLeaves(); loadPolicy(); Alert.alert('Done', 'Leave request submitted'); }
    catch (e) { Alert.alert('Could not apply', e.message); }
  }
  async function applyWfh() {
    try { await post('/wfh', { wfh_date: wd, reason: wr }); setWd(''); setWr(''); loadPolicy(); loadWfh(); Alert.alert('Done', 'WFH request sent to HR'); }
    catch (e) { Alert.alert('Could not request WFH', e.message); }
  }
  async function changePw() {
    if (np.length < 8) return Alert.alert('Password too short', 'Use at least 8 characters');
    try { await post('/auth/change-password', { old_password: op, new_password: np }); setOp(''); setNp(''); Alert.alert('Done', 'Password changed'); }
    catch (e) { Alert.alert('Could not change password', e.message); }
  }

  // ---------- generic modules ----------
  const reloadMod = async n => { try { setMr(await call('/m/' + (n || mn))); } catch (e) {} };
  async function openMod(n) {
    try { setMm(await call('/m/' + n + '/meta')); setMn(n); setMf(null); setMv({}); await reloadMod(n); } catch (e) { Alert.alert('Not available', e.message); }
  }
  const formFields = mm ? (mf === 'new' ? mm.fields.filter(f => !f.manageOnly && !f.ownerSet && !f.system && f.t !== 'ref') : mm.fields.filter(f => mm.ownerEdit.includes(f.k) && !f.system)) : [];
  const showVal = (f, row) => { if (f.t === 'file') return null; const v = f.t === 'ref' ? row[f.k + '_label'] : row[f.k]; if (v == null || v === '') return null; return f.t === 'bool' ? (v ? 'Yes' : 'No') : f.t === 'datetime' ? new Date(v).toLocaleString() : String(v); };
  async function pickDoc(f, kind) {
    try {
      const perm = kind === 'camera' ? await ImagePicker.requestCameraPermissionsAsync() : await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) return Alert.alert('Permission needed', kind === 'camera' ? 'Allow camera access to take a photo.' : 'Allow photo access to choose from gallery.');
      const r = kind === 'camera' ? await ImagePicker.launchCameraAsync({ quality: 0.6 }) : await ImagePicker.launchImageLibraryAsync({ quality: 0.6, mediaTypes: ['images'] });
      if (r.canceled || !r.assets || !r.assets[0]) return;
      setMv(prev => ({ ...prev, [f.k]: { uri: r.assets[0].uri, name: f.k + '.jpg', type: r.assets[0].mimeType || 'image/jpeg' } }));
    } catch (e) { Alert.alert('Could not attach', e.message); }
  }
  const docMenu = f => Alert.alert(f.l, 'Attach a clear photo of the document.', [
    { text: 'Take a photo', onPress: () => pickDoc(f, 'camera') }, { text: 'Choose from gallery', onPress: () => pickDoc(f, 'gallery') }, { text: 'Cancel', style: 'cancel' }]);
  async function saveMod() {
    const body = {}, files = {};
    for (const f of formFields) {
      if (f.t === 'file') {
        if (mv[f.k] && mv[f.k].uri) files[f.k] = mv[f.k];
        else if (f.req && mf === 'new') return Alert.alert('Document needed', `${f.l} is required. Please attach a photo.`);
        continue;
      }
      let v = mv[f.k]; if (v === undefined || v === '') continue;
      if (f.t === 'datetime') { const d = new Date(String(v).replace(' ', 'T')); if (isNaN(d)) return Alert.alert('Invalid date and time', f.l + ': use YYYY-MM-DD HH:MM'); v = d.toISOString(); }
      body[f.k] = v;
    }
    try {
      const url = '/m/' + mn + (mf === 'new' ? '' : '/' + mf.id), method = mf === 'new' ? 'POST' : 'PUT';
      if (Object.keys(files).length) {
        const fd = new FormData();
        Object.entries(body).forEach(([k, v]) => fd.append(k, String(v)));
        for (const [k, fl] of Object.entries(files)) fd.append(k, { uri: fl.uri, type: fl.type || 'image/jpeg', name: fl.name || (k + '.jpg') });
        await call(url, { method, body: fd });
      } else await call(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      setMf(null); setMv({}); reloadMod(); loadCounts();
    } catch (e) { Alert.alert('Could not save', e.message); }
  }

  // ======================= screens =======================
  if (!ready) return <View style={[s.c, { justifyContent: 'center', alignItems: 'center' }]}><ActivityIndicator color={C.brand} size="large" /></View>;

  if (!user) return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1, backgroundColor: C.dark }}>
      <View style={{ paddingTop: TOP + 22, paddingHorizontal: 26, paddingBottom: 26 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <View style={[s.logo, { backgroundColor: '#fff', padding: 5 }]}><Image source={require('./assets/logo-mark.png')} style={{ width: 44, height: 44 }} resizeMode="contain" /></View>
          <View style={{ marginLeft: 14 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <Text style={{ color: '#fff', fontSize: 30, fontWeight: '800' }}>Rudifyy</Text>
              <View style={{ backgroundColor: 'rgba(103,232,249,0.2)', paddingHorizontal: 9, paddingVertical: 3, borderRadius: 12, marginLeft: 8 }}>
                <Text style={{ color: '#67e8f9', fontSize: 11, fontWeight: '800', letterSpacing: 0.8 }}>HRMS</Text>
              </View>
            </View>
            <Text style={{ color: '#c9d6f7', fontSize: 14, marginTop: 2 }}>Attendance, leave and payslips in one place</Text>
          </View>
        </View>
      </View>
      <ScrollView keyboardShouldPersistTaps="handled" style={s.sheet} contentContainerStyle={{ padding: 24, paddingBottom: 50 }}>
        <Text style={[s.h, { marginBottom: 4 }]}>Welcome back</Text>
        <Text style={{ color: C.muted, marginBottom: 18 }}>Sign in to your Rudifyy account</Text>
        <Input label="Email" placeholder="you@company.com" autoCapitalize="none" keyboardType="email-address" returnKeyType="next" onSubmitEditing={() => pwRef.current && pwRef.current.focus()} value={email} onChangeText={setEmail} />
        <View style={{ marginBottom: 12 }}><Text style={s.label}>Password</Text>
          <View><TextInput ref={pwRef} placeholderTextColor="#8a96a8" style={[s.input, { paddingRight: 46 }]} placeholder="Your password" secureTextEntry={!showPw} returnKeyType="go" onSubmitEditing={login} value={pw} onChangeText={setPw} />
            <TouchableOpacity style={{ position: 'absolute', right: 12, top: 13 }} onPress={() => setShowPw(!showPw)}><Ionicons name={showPw ? 'eye-off-outline' : 'eye-outline'} size={22} color={C.muted} /></TouchableOpacity></View></View>
        <Btn title={loginBusy ? 'Signing in...' : 'Sign in'} onPress={login} disabled={loginBusy} />
        {googleReadyFor(gids) && <>
          <View style={s.or}><View style={s.orLine} /><Text style={{ color: C.muted, marginHorizontal: 10 }}>or</Text><View style={s.orLine} /></View>
          <GoogleButton onToken={googleLogin} ids={gids} />
        </>}
        {!PROD_API && <>
          <TouchableOpacity onPress={() => setServerOpen(!serverOpen)} style={{ marginTop: 26, alignItems: 'center' }}><Text style={{ color: C.brand, fontWeight: '600' }}>{serverOpen ? 'Hide server settings' : 'Server settings'}</Text></TouchableOpacity>
          {serverOpen && <View style={[s.card, { marginTop: 12 }]}>
            <Input label="Server address" autoCapitalize="none" placeholder="http://192.168.1.65:3000" value={serverText} onChangeText={setServerText} />
            <Text style={{ color: C.muted, fontSize: 13, marginBottom: 10 }}>Use your computer's IP while testing (phone on the same WiFi), or your https address once the server is live.</Text>
            <Btn title="Save and test connection" kind="ghost" onPress={saveServer} /></View>}
        </>}
        <View style={{ flexDirection: 'row', justifyContent: 'center', alignItems: 'center', marginTop: 18, gap: 14 }}>
          <TouchableOpacity onPress={() => openDoc('/privacy.html', 'Privacy Policy')}><Text style={{ color: C.muted, fontSize: 13, textDecorationLine: 'underline' }}>Privacy Policy</Text></TouchableOpacity>
          <Text style={{ color: C.muted, fontSize: 13 }}>|</Text>
          <TouchableOpacity onPress={() => openDoc('/terms.html', 'Terms of Service')}><Text style={{ color: C.muted, fontSize: 13, textDecorationLine: 'underline' }}>Terms of Service</Text></TouchableOpacity>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>);

  if (cam) return (
    <View style={{ flex: 1, backgroundColor: '#000' }}>
      <CameraView ref={camRef} style={StyleSheet.absoluteFill} facing="front" />
      <View style={s.camTop}><Text style={s.camTitle}>{cam === 'check-in' ? 'Check in' : 'Check out'}</Text><Text style={s.camHint}>Centre your face in the frame and hold still</Text></View>
      <View style={s.oval} pointerEvents="none" />
      <View style={s.camBar}>{busy ? <><ActivityIndicator color="#fff" size="large" /><Text style={{ color: '#fff', marginTop: 10 }}>Checking your location...</Text></> : <>
        <TouchableOpacity style={s.shutter} onPress={snapAndSubmit}><View style={s.shutterIn} /></TouchableOpacity>
        <TouchableOpacity onPress={() => setCam(null)}><Text style={{ color: '#fff', marginTop: 16, fontSize: 15 }}>Cancel</Text></TouchableOpacity></>}</View>
    </View>);

  // ----- monthly attendance: card on Home + full screen with calendar and day details -----
  const here = att && att.month === curMonth ? att : null, sm = here ? here.summary : null;
  const openAtt = () => { setAttMonth(curMonth); setAttDay(todayStr); setAttOpen(true); };
  const closeAtt = () => { setAttOpen(false); setAttMonth(curMonth); setAttDay(null); };
  const PctBar = ({ p }) => <View style={s.track}><View style={[s.fill, { width: `${Math.min(100, p || 0)}%`, backgroundColor: pctColor(p) }]} /></View>;
  const attCard = (
    <TouchableOpacity style={[s.card, { marginTop: 14, marginBottom: 0 }]} activeOpacity={0.88} onPress={openAtt}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <View><Text style={{ color: C.muted, fontSize: 13 }}>Attendance, {monthTitle(curMonth)}</Text>
          <Text style={{ fontSize: 34, fontWeight: '800', color: pctColor(sm && sm.percent), marginTop: 2 }}>{sm ? (sm.percent == null ? '-' : sm.percent + '%') : '...'}</Text></View>
        <View style={{ alignItems: 'flex-end' }}><Text style={{ color: C.brand, fontWeight: '700' }}>See every day</Text><Ionicons name="chevron-forward" size={20} color={C.brand} /></View>
      </View>
      <PctBar p={sm && sm.percent} />
      <Text style={{ color: C.muted, marginTop: 8, fontSize: 13 }}>{sm ? (sm.working_days ? `${sm.present} of ${sm.working_days} working days present` : 'No working days counted yet') + (sm.leave ? ` · ${sm.leave} on leave` : '') + (sm.absent ? ` · ${sm.absent} absent` : '') : attErr || 'Loading...'}</Text>
    </TouchableOpacity>);

  // ----- three-lines menu entries, Home tiles (pinned shortcuts) -----
  const ENTRIES = [
    { id: 'home', title: 'Home', icon: 'home-outline' }, { id: 'attendance', title: 'Attendance', icon: 'calendar-outline' },
    { id: 'leave', title: 'Leave and WFH', icon: 'airplane-outline' }, { id: 'pay', title: 'Payslips', icon: 'wallet-outline' },
    ...(isMgr ? [{ id: 'dash', title: 'Dashboard', icon: 'stats-chart-outline' }] : []),
    { id: 'profile', title: 'My Profile', icon: 'person-outline' }, { id: 'password', title: 'Change password', icon: 'key-outline' },
    ...mods.map(m => ({ id: 'm:' + m.name, title: m.title, icon: MOD_ICON[m.name] || 'apps-outline' })) ];
  const goEntry = id => {
    if (attOpen && id !== 'attendance') closeAtt();
    if (id === 'home') setTab('home');
    else if (id === 'attendance') { setTab('home'); openAtt(); }
    else if (id === 'leave') setTab('leave');
    else if (id === 'pay') setTab('pay');
    else if (id === 'dash') setTab('dash');
    else if (id === 'profile' || id === 'password') setTab('acct');
    else if (id.startsWith('m:')) { setTab('more'); openMod(id.slice(2)); }
  };
  const openDrawer = () => { setDq(''); setDrawer(true); Animated.timing(slide, { toValue: 0, duration: 220, useNativeDriver: true }).start(); };
  const closeDrawer = after => { Animated.timing(slide, { toValue: -340, duration: 170, useNativeDriver: true }).start(() => { setDrawer(false); if (after) after(); }); };
  const defaultPins = ['attendance', 'leave', 'pay', ...(isMgr ? ['dash'] : []), 'm:announcements', 'm:tasks', 'm:helpdesk', 'm:expenses', 'profile'];
  const pinned = (pins || defaultPins).filter(id => ENTRIES.some(e => e.id === id && e.id !== 'home' && e.id !== 'password'));
  const togglePin = async id => {
    const list = pinned.includes(id) ? pinned.filter(x => x !== id) : [...pinned, id];
    setPins(list); try { await SecureStore.setItemAsync('pins_' + user.id, JSON.stringify(list)); } catch (e) {}
  };
  const tileBadge = id => {
    if (id === 'attendance') { const p = sm ? sm.percent : counts && counts.attendance_percent; return p == null ? null : p + '%'; }
    if (id === 'leave') return counts ? String(counts.leave) : null;
    if (id === 'pay') return counts ? String(counts.payslips) : null;
    if (id.startsWith('m:')) { const c = counts && counts.modules && counts.modules[id.slice(2)]; return c ? String(c.n) : null; }
    return null;
  };
  const tileW = Math.floor((W - 36 - 24) / 3);
  const renderTile = id => {
    const e = ENTRIES.find(x => x.id === id), b = tileBadge(id); if (!e) return null;
    return (
      <TouchableOpacity key={id} activeOpacity={0.85} onPress={() => goEntry(id)} style={[s.gtile, { width: tileW }]}
        onLongPress={() => Alert.alert(e.title, 'Remove this tile from Home?', [{ text: 'Cancel', style: 'cancel' }, { text: 'Remove', style: 'destructive', onPress: () => togglePin(id) }])}>
        {b != null ? <View style={s.gbadge}><Text style={s.gbadgeT}>{b}</Text></View> : null}
        <Ionicons name={e.icon} size={32} color={C.brand} />
        <View style={s.gname}><Text numberOfLines={2} style={s.gnameT}>{e.title}</Text></View>
      </TouchableOpacity>);
  };
  const tilesSection = (
    <View>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 22 }}>
        <Text style={[s.section, { marginTop: 0, marginBottom: 0 }]}>My shortcuts</Text>
        <TouchableOpacity onPress={() => setPicker(true)} style={s.plus}><Ionicons name="add" size={22} color="#fff" /></TouchableOpacity>
      </View>
      <Text style={{ color: C.muted, fontSize: 13, marginTop: 4, marginBottom: 12 }}>Tap + to add or remove tiles. Long-press a tile to remove it.</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>{pinned.map(renderTile)}</View>
      {pinned.length === 0 && <Empty text="No tiles yet. Tap + to add one." />}
    </View>);

  const homeScreen = (
    <ScrollView contentContainerStyle={{ paddingBottom: 24 }} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={C.brand} />}>
      <View style={s.hero}>
        <Text style={{ color: '#b5dce7', fontSize: 14 }}>{hr < 12 ? 'Good morning' : hr < 17 ? 'Good afternoon' : 'Good evening'}</Text>
        <Text style={{ color: '#fff', fontSize: 26, fontWeight: '800', marginTop: 2 }}>{user.name}</Text>
        <Text style={{ color: '#b5dce7', marginTop: 2 }}>{now.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })}</Text>
        <View style={s.heroStatus}>
          <Ionicons name={today ? (today.check_out_at ? 'checkmark-done-circle' : 'checkmark-circle') : 'time-outline'} size={22} color="#7fe0f2" />
          <Text style={{ color: '#fff', marginLeft: 10, fontSize: 15, flex: 1 }}>{today ? (today.check_out_at ? `Day complete. Out at ${fmtTime(today.check_out_at)}` : `Checked in at ${fmtTime(today.check_in_at)}`) : 'You have not checked in yet'}</Text>
        </View>
        {(!today || !today.check_out_at) && <Btn kind="light" icon={today ? 'log-out-outline' : 'camera-outline'} title={today ? 'Check out with selfie' : 'Check in with selfie'} onPress={() => startFlow(today ? 'check-out' : 'check-in')} style={{ marginTop: 14 }} />}
      </View>
      {attCard}
      <View style={{ flexDirection: 'row', gap: 12, marginTop: 14 }}>
        <View style={[s.card, s.stat]}><Text style={s.statN}>{monthPresent}</Text><Text style={s.statL}>Days present this month</Text></View>
        <View style={[s.card, s.stat]}><Text style={s.statN}>{hoursToday}</Text><Text style={s.statL}>Hours today</Text></View>
      </View>
      {user.is_field_staff && <View style={[s.card, { flexDirection: 'row', alignItems: 'center' }]}>
        <Ionicons name="navigate-circle-outline" size={30} color={C.brand} />
        <View style={{ flex: 1, marginHorizontal: 12 }}><Text style={{ fontWeight: '700', color: C.ink }}>Duty tracking</Text><Text style={{ color: C.muted, fontSize: 13 }}>Shares your location with the office while you are on duty</Text></View>
        <Switch value={tracking} onValueChange={v => (v ? startTrack() : stopTrack())} trackColor={{ true: C.brand }} />
      </View>}
      {tilesSection}
      <Text style={s.section}>Recent attendance</Text>
      {rows.length === 0 && <Empty text="Your attendance will show up here." />}
      {rows.slice(0, 10).map(r => (
        <View key={r.id} style={[s.card, { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 12 }]}>
          <View><Text style={{ fontWeight: '700', color: C.ink }}>{new Date(r.work_date + 'T00:00:00').toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' })}</Text>
            <Text style={{ color: C.muted, marginTop: 2 }}>{fmtTime(r.check_in_at)} to {fmtTime(r.check_out_at)}</Text></View>
          <Badge text={r.status === 'wfh' ? 'WFH' : 'Present'} />
        </View>))}
    </ScrollView>);

  const selDay = att && (att.days.find(d => d.date === attDay) || null);
  const STATE_LABEL = { present: 'Present', wfh: 'Work from home', leave: 'On leave', absent: 'Absent', off: 'Weekly off', holiday: 'Holiday', pending: 'Not checked in yet', future: 'Upcoming day', na: 'Before your joining date' };
  const dayDetail = (d) => {
    const live = d.ongoing && d.check_in_at ? (Date.now() - new Date(d.check_in_at)) / 3600000 : null;
    const Row = ({ a, b, c }) => <View style={s.line}><Text style={{ color: C.muted }}>{a}</Text><Text style={{ color: c || C.ink, fontWeight: '600', flexShrink: 1, textAlign: 'right', marginLeft: 12 }}>{b}</Text></View>;
    const [bg, fg] = DAY[d.state] || DAY.future;
    return (
      <View style={s.card}>
        <Text style={{ fontSize: 17, fontWeight: '800', color: C.ink }}>{new Date(d.date + 'T00:00:00').toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginTop: 8, marginBottom: 6 }}>
          <View style={{ backgroundColor: bg, borderWidth: 1, borderColor: fg + '55', paddingHorizontal: 11, paddingVertical: 4, borderRadius: 12, marginRight: 8 }}>
            <Text style={{ color: fg, fontWeight: '700', fontSize: 12.5 }}>{STATE_LABEL[d.state]}{d.state === 'holiday' && d.holiday_name ? `: ${d.holiday_name}` : ''}{d.state === 'leave' && d.leave_type ? `: ${d.leave_type}` : ''}</Text></View>
          {d.late ? <Badge text="Late" /> : null}
        </View>
        {d.check_in_at ? <>
          <Row a="Checked in" b={fmtDT(d.check_in_at)} />
          <Row a="Checked out" b={d.check_out_at ? fmtDT(d.check_out_at) : d.ongoing ? 'Still working' : 'Missing'} c={!d.check_out_at && !d.ongoing ? C.bad : null} />
          <Row a="Active hours" b={d.hours != null ? hm(d.hours) : live != null ? `${hm(live)} so far` : 'Not available'} c={d.hours == null && !d.ongoing ? C.bad : null} />
          {d.wfh ? <Row a="Location" b="Work from home" /> : d.distance_m != null ? <Row a="Location" b={`${d.distance_m} m from office`} /> : null}
          {d.missing_checkout ? <Text style={{ color: C.bad, fontSize: 13, marginTop: 6 }}>You did not check out on this day, so the hours cannot be counted. Please tell HR if this is wrong.</Text> : null}
          {d.extra ? <Text style={{ color: C.muted, fontSize: 13, marginTop: 6 }}>You worked on a day off. It is shown here but not added to the monthly percent.</Text> : null}
        </> : <Text style={{ color: C.muted, marginTop: 4 }}>{d.state === 'absent' ? 'No check-in was recorded on this working day.' : d.state === 'pending' ? 'Check in from the Home tab.' : 'No attendance on this day.'}</Text>}
      </View>);
  };
  const attScreen = (
    <ScrollView contentContainerStyle={{ paddingBottom: 30 }} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await loadAtt(); setRefreshing(false); }} tintColor={C.brand} />}>
      <TouchableOpacity onPress={closeAtt} style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 6 }}><Ionicons name="chevron-back" size={20} color={C.brand} /><Text style={{ color: C.brand, fontWeight: '600' }}>Back</Text></TouchableOpacity>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
        <TouchableOpacity onPress={() => { setAttMonth(shiftMonth(attMonth, -1)); setAttDay(null); }} style={s.arrow}><Ionicons name="chevron-back" size={20} color={C.brand} /></TouchableOpacity>
        <Text style={{ fontSize: 20, fontWeight: '800', color: C.ink }}>{monthTitle(attMonth)}</Text>
        <TouchableOpacity disabled={attMonth >= curMonth} onPress={() => { setAttMonth(shiftMonth(attMonth, 1)); setAttDay(null); }} style={[s.arrow, attMonth >= curMonth && { opacity: 0.3 }]}><Ionicons name="chevron-forward" size={20} color={C.brand} /></TouchableOpacity>
      </View>
      {!att || att.month !== attMonth ? (attErr ? <Empty text={attErr} /> : <ActivityIndicator color={C.brand} style={{ marginVertical: 30 }} />) : <>
        <View style={s.card}>
          <View style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between' }}>
            <View><Text style={{ color: C.muted, fontSize: 13 }}>Month attendance</Text>
              <Text style={{ fontSize: 40, fontWeight: '800', color: pctColor(att.summary.percent) }}>{att.summary.percent == null ? '-' : att.summary.percent + '%'}</Text></View>
            <Text style={{ color: C.muted, textAlign: 'right', marginBottom: 8 }}>{att.summary.present} of {att.summary.working_days} working days</Text>
          </View>
          <PctBar p={att.summary.percent} />
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginTop: 12 }}>
            {[['Present', att.summary.present, 'present'], ['WFH', att.summary.wfh, 'wfh'], ['Leave', att.summary.leave, 'leave'], ['Absent', att.summary.absent, 'absent'], ['Late', att.summary.late, 'absent'], ['Hours', att.summary.total_hours, 'present']].map(([l, n, k]) => (
              <View key={l} style={[s.mini, { backgroundColor: DAY[k][0] }]}><Text style={{ fontSize: 18, fontWeight: '800', color: DAY[k][1] }}>{n}</Text><Text style={{ fontSize: 11.5, color: DAY[k][1] }}>{l}</Text></View>))}
          </View>
          <Text style={{ color: C.muted, fontSize: 12, marginTop: 10 }}>Percent = days present ÷ working days so far. Weekly offs, holidays and approved leave are not counted. Tap a day for details.</Text>
        </View>
        <View style={s.card}>
          <View style={{ flexDirection: 'row' }}>{['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((d, i) => <Text key={i} style={s.wd}>{d}</Text>)}</View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
            {[...Array(att.days[0].weekday)].map((_, i) => <View key={'e' + i} style={s.cellBox} />)}
            {att.days.map(d => { const [bg, fg] = DAY[d.state] || DAY.future, on = selDay && selDay.date === d.date;
              return (<View key={d.date} style={s.cellBox}><TouchableOpacity activeOpacity={0.7} onPress={() => setAttDay(d.date)}
                style={[s.cell, { backgroundColor: bg }, d.state === 'pending' && { borderWidth: 1, borderColor: C.brand }, on && { borderWidth: 2, borderColor: C.ink }]}>
                <Text style={{ color: fg, fontWeight: d.date === att.today ? '800' : '600', fontSize: 14 }}>{d.day}</Text>
                {d.late && d.check_in_at ? <View style={s.dot} /> : null}</TouchableOpacity></View>); })}
          </View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginTop: 12 }}>
            {[['present', 'Present'], ['wfh', 'WFH'], ['leave', 'Leave'], ['absent', 'Absent'], ['holiday', 'Holiday'], ['off', 'Off']].map(([k, l]) => (
              <View key={k} style={{ flexDirection: 'row', alignItems: 'center', marginRight: 14, marginBottom: 4 }}><View style={{ width: 12, height: 12, borderRadius: 4, backgroundColor: DAY[k][0], borderWidth: 1, borderColor: DAY[k][1] + '66', marginRight: 6 }} /><Text style={{ color: C.muted, fontSize: 12 }}>{l}</Text></View>))}
          </View>
        </View>
        {selDay ? dayDetail(selDay) : <Empty text="Tap a day in the calendar to see check-in, check-out and hours." />}
      </>}
    </ScrollView>);

  // ----- Dashboard (admin, HR, manager): same numbers as the web dashboard -----
  const dashScreen = (
    <ScrollView contentContainerStyle={{ paddingBottom: 24 }} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await loadDash(); setRefreshing(false); }} tintColor={C.brand} />}>
      {!dash ? (dashErr ? <Empty text={dashErr} /> : <ActivityIndicator color={C.brand} style={{ marginVertical: 30 }} />) : (() => {
        const tot = Math.max(1, dash.employees), seg = [['In office', dash.in_office, '#ffffff'], ['Working from home', dash.wfh_today, '#7fe0f2'], ['On leave', dash.on_leave, '#ffc857'], ['Not checked in', dash.not_checked_in, 'rgba(255,255,255,0.28)']];
        const items = [[dash.pending_leaves, 'Leave requests to review'], [dash.pending_wfh, 'WFH requests to review'], [dash.pending_expenses, 'Expenses to approve'], [dash.open_tickets, 'Open helpdesk tickets'], [dash.pending_resignations, 'Resignations to process']].filter(x => x[0] > 0);
        const mx = Math.max(1, ...dash.departments.map(x => x.c)), MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
        const KPI = ({ n, l, ic }) => <View style={[s.card, s.stat, { marginBottom: 12 }]}><Ionicons name={ic} size={20} color={C.brand} /><Text style={[s.statN, { marginTop: 6 }]}>{n}</Text><Text style={s.statL}>{l}</Text></View>;
        return <>
          <View style={s.hero}>
            <Text style={{ color: '#b5dce7', fontSize: 14 }}>{now.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</Text>
            <View style={{ flexDirection: 'row', alignItems: 'baseline', marginTop: 4 }}><Text style={{ color: '#fff', fontSize: 46, fontWeight: '800' }}>{Math.min(100, dash.percent)}%</Text><Text style={{ color: '#b5dce7', marginLeft: 8, fontSize: 15 }}>present today</Text></View>
            <View style={{ flexDirection: 'row', height: 12, borderRadius: 6, overflow: 'hidden', backgroundColor: 'rgba(255,255,255,0.2)', marginTop: 8 }}>
              {seg.map(([l, n, c]) => (n > 0 ? <View key={l} style={{ width: `${n / tot * 100}%`, backgroundColor: c }} /> : null))}</View>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginTop: 12 }}>
              {seg.map(([l, n, c]) => <View key={l} style={{ flexDirection: 'row', alignItems: 'center', marginRight: 16, marginBottom: 4 }}><View style={{ width: 10, height: 10, borderRadius: 3, backgroundColor: c, marginRight: 6 }} /><Text style={{ color: '#e6f6fa', fontSize: 13 }}>{l} <Text style={{ fontWeight: '800' }}>{n}</Text></Text></View>)}</View>
            {dash.off_today ? <View style={{ alignSelf: 'flex-start', backgroundColor: 'rgba(255,255,255,0.18)', paddingHorizontal: 12, paddingVertical: 4, borderRadius: 12, marginTop: 6 }}><Text style={{ color: '#fff', fontWeight: '700', fontSize: 12.5 }}>Today: {dash.off_reason}</Text></View> : null}
          </View>
          <View style={{ flexDirection: 'row', gap: 12, marginTop: 14 }}><KPI n={dash.employees} l="Active employees" ic="people-outline" /><KPI n={dash.present} l="Present today" ic="time-outline" /></View>
          <View style={{ flexDirection: 'row', gap: 12 }}><KPI n={dash.on_leave} l="On leave today" ic="calendar-outline" /><KPI n={dash.open_tickets} l="Open helpdesk tickets" ic="help-buoy-outline" /></View>
          <View style={s.card}><Text style={s.cardT}>Waiting for you</Text>
            {items.length ? items.map(([n, l]) => <View key={l} style={s.line}><Text style={{ color: C.ink }}>{l}</Text><View style={{ backgroundColor: '#fbefd5', borderRadius: 12, paddingHorizontal: 10, paddingVertical: 2 }}><Text style={{ color: '#80560b', fontWeight: '800' }}>{n}</Text></View></View>)
              : <View style={{ flexDirection: 'row', alignItems: 'center' }}><Ionicons name="checkmark-circle" size={26} color={C.ok} /><Text style={{ color: C.muted, marginLeft: 10 }}>Nothing is waiting. You are all caught up.</Text></View>}</View>
          <View style={s.card}><Text style={s.cardT}>People by department</Text>
            {dash.departments.length ? dash.departments.map(x => <View key={x.name} style={{ marginBottom: 10 }}><View style={{ flexDirection: 'row', justifyContent: 'space-between' }}><Text style={{ color: C.ink }}>{x.name}</Text><Text style={{ fontWeight: '800', color: C.ink }}>{x.c}</Text></View>
              <View style={s.track}><View style={[s.fill, { width: `${x.c / mx * 100}%` }]} /></View></View>) : <Text style={{ color: C.muted }}>No employees yet.</Text>}</View>
          <View style={s.card}><Text style={s.cardT}>Upcoming holidays</Text>
            {dash.holidays.length ? dash.holidays.map(x => { const d = new Date(x.d + 'T00:00:00'); return <View key={x.d} style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 10 }}><View style={s.dt}><Text style={{ fontWeight: '800', color: '#08516b', fontSize: 18 }}>{d.getDate()}</Text><Text style={{ color: '#08516b', fontSize: 11.5, fontWeight: '600' }}>{MON[d.getMonth()]}</Text></View><Text style={{ marginLeft: 12, color: C.ink, flex: 1 }}>{x.name}</Text></View>; }) : <Text style={{ color: C.muted }}>No upcoming holidays.</Text>}</View>
          <View style={s.card}><Text style={s.cardT}>Latest announcements</Text>
            {dash.announcements.length ? dash.announcements.map((x, i) => <View key={i} style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 10 }}><View style={s.dt}><Text style={{ fontWeight: '800', color: '#08516b', fontSize: 18 }}>{x.d.slice(8)}</Text><Text style={{ color: '#08516b', fontSize: 11.5, fontWeight: '600' }}>{MON[+x.d.slice(5, 7) - 1]}</Text></View><Text style={{ marginLeft: 12, color: C.ink, flex: 1 }}>{x.title}</Text></View>) : <Text style={{ color: C.muted }}>No announcements yet.</Text>}</View>
        </>;
      })()}
    </ScrollView>);

  const sel = pol && pol.my_balances.find(b => b.id === ltype);
  const leaveScreen = (
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: 24 }}>
      <Segment options={[['leave', 'Leave'], ['wfh', 'Work from home']]} value={sub} onChange={setSub} />
      {sub === 'leave' ? <>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0, marginBottom: 12 }}>
          {(pol ? pol.my_balances : []).map(b => (
            <TouchableOpacity key={b.id} onPress={() => setLtype(b.id)} style={[s.bal, ltype === b.id && { borderColor: C.brand, backgroundColor: C.tint }]}>
              <Text style={{ color: C.muted, fontSize: 13 }}>{b.name}</Text>
              <Text style={{ fontSize: 26, fontWeight: '800', color: C.ink }}>{b.paid ? b.available : 'Unpaid'}</Text>
              <Text style={{ color: C.muted, fontSize: 12 }}>{b.paid ? (b.carry_forward ? 'days, carries forward' : 'days, lapses monthly') : 'salary is deducted'}</Text>
            </TouchableOpacity>))}
        </ScrollView>
        <View style={s.card}>
          <Text style={s.cardT}>Apply for leave{sel ? ` (${sel.name})` : ''}</Text>
          <DateField label="From" value={lf} onChange={v => { setLf(v); if (!lt || lt < v) setLt(v); }} />
          <DateField label="To" value={lt} onChange={setLt} />
          <Input label="Reason" placeholder="Optional" value={lr} onChangeText={setLr} />
          <Btn title="Submit request" onPress={applyLeave} />
        </View>
        <Text style={s.section}>My requests</Text>
        {leaves.length === 0 && <Empty text="No leave requests yet." />}
        {leaves.map(l => (
          <View key={l.id} style={[s.card, { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }]}>
            <View><Text style={{ fontWeight: '700', color: C.ink }}>{l.type || 'Leave'}</Text><Text style={{ color: C.muted, marginTop: 2 }}>{l.from_date} to {l.to_date}</Text></View><Badge text={l.status} /></View>))}
      </> : <>
        <View style={s.card}>
          <Text style={s.cardT}>This month</Text>
          <Text style={{ color: C.ink, fontSize: 15 }}>{pol ? `${pol.wfh.used} of ${pol.wfh.limit} WFH days used` : '...'}</Text>
          <View style={s.track}><View style={[s.fill, { width: pol && pol.wfh.limit ? `${Math.min(100, pol.wfh.used / pol.wfh.limit * 100)}%` : '0%' }]} /></View>
          <Text style={{ color: C.muted, fontSize: 12, marginTop: 6 }}>The monthly limit is set by your admin.</Text>
        </View>
        <View style={s.card}>
          <Text style={s.cardT}>Request work from home</Text>
          <DateField label="Date" value={wd} onChange={setWd} />
          <Input label="Reason for HR" placeholder="Why do you need to work from home?" value={wr} onChangeText={setWr} />
          <Btn title="Send to HR" onPress={applyWfh} />
        </View>
        <Text style={s.section}>My requests</Text>
        {wfhs.length === 0 && <Empty text="No WFH requests yet." />}
        {wfhs.map(w => (<View key={w.id} style={[s.card, { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }]}><Text style={{ fontWeight: '700', color: C.ink }}>{w.wfh_date}</Text><Badge text={w.status} /></View>))}
      </>}
    </ScrollView>);

  const payScreen = (
    <ScrollView contentContainerStyle={{ paddingBottom: 24 }}>
      {slips.length === 0 && <Empty text="No payslips yet. They appear here after payroll is generated." />}
      {slips.map(p => {
        const ded = +p.pf + +p.esi + +p.professional_tax + +p.tds + +(p.other_deductions || 0), open = openSlip === p.id;
        const Line = ({ a, b }) => <View style={s.line}><Text style={{ color: C.muted }}>{a}</Text><Text style={{ color: C.ink, fontWeight: '600' }}>{b}</Text></View>;
        return (
          <TouchableOpacity key={p.id} style={s.card} activeOpacity={0.9} onPress={() => setOpenSlip(open ? null : p.id)}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <View><Text style={{ color: C.muted }}>{p.month}</Text><Text style={{ fontSize: 24, fontWeight: '800', color: C.ink }}>Rs. {money(p.net)}</Text><Text style={{ color: C.muted, fontSize: 12 }}>Net pay, {p.paid_days} of {p.month_days} days paid</Text></View>
              <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={22} color={C.muted} /></View>
            {open && <View style={{ marginTop: 12, borderTopWidth: 1, borderTopColor: C.line, paddingTop: 8 }}>
              <Line a="Basic" b={money(p.basic)} /><Line a="HRA" b={money(p.hra)} /><Line a="Allowances" b={money(p.allowances)} />
              {+p.bonus > 0 && <Line a="Bonus / overtime" b={money(p.bonus)} />}<Line a="Gross" b={money(p.gross)} />
              <Line a="PF" b={money(p.pf)} /><Line a="ESI" b={money(p.esi)} /><Line a="Professional tax" b={money(p.professional_tax)} /><Line a="TDS" b={money(p.tds)} />
              {+p.other_deductions > 0 && <Line a="Other deductions" b={money(p.other_deductions)} />}<Line a="Total deductions" b={money(ded)} /></View>}
          </TouchableOpacity>);
      })}
    </ScrollView>);

  const moreScreen = !mn ? (
    <View style={{ flex: 1 }}>
      <FlatList data={mods} numColumns={2} ListEmptyComponent={<Empty text="No sections available." />} keyExtractor={m => m.name} columnWrapperStyle={{ gap: 12 }} contentContainerStyle={{ paddingBottom: 24 }} renderItem={({ item }) => {
          const c = counts && counts.modules && counts.modules[item.name], on = pinned.includes('m:' + item.name);
          return (
            <TouchableOpacity style={[s.card, s.tile]} onPress={() => openMod(item.name)} activeOpacity={0.85}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                <View style={s.tileIco}><Ionicons name={MOD_ICON[item.name] || 'apps-outline'} size={22} color={C.brand} /></View>
                <TouchableOpacity onPress={() => togglePin('m:' + item.name)} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
                  <Ionicons name={on ? 'bookmark' : 'bookmark-outline'} size={22} color={on ? C.brand : '#8a96a8'} /></TouchableOpacity>
              </View>
              <Text style={{ fontWeight: '700', color: C.ink, marginTop: 10 }}>{item.title}</Text>
              <Text style={{ color: C.muted, fontSize: 12.5, marginTop: 2 }}>{c ? `${c.n} ${c.label}` : 'Tap to open'}</Text>
              <Text style={{ color: on ? C.brand : '#8a96a8', fontSize: 11.5, marginTop: 6, fontWeight: '600' }}>{on ? 'On your Home' : 'Tap bookmark to add to Home'}</Text>
            </TouchableOpacity>); }} /></View>
  ) : mf ? (
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: 30 }}>
      <Text style={s.h}>{mf === 'new' ? 'New' : 'Update'}: {mm.title}</Text>
      {formFields.map(f => (
        <View key={f.k}>
          {f.t === 'select' ? <View style={{ marginBottom: 12 }}><Text style={s.label}>{f.l}{f.req ? ' *' : ''}</Text><View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>{f.options.map(o => <Chip key={o} label={o} on={mv[f.k] === o} onPress={() => setMv({ ...mv, [f.k]: o })} />)}</View></View>
          : f.t === 'bool' ? <View style={{ marginBottom: 12 }}><Text style={s.label}>{f.l}</Text><View style={{ flexDirection: 'row' }}>{[true, false].map(b => <Chip key={String(b)} label={b ? 'Yes' : 'No'} on={mv[f.k] === b} onPress={() => setMv({ ...mv, [f.k]: b })} />)}</View></View>
          : f.t === 'date' ? <DateField label={f.l + (f.req ? ' *' : '')} value={mv[f.k] || ''} onChange={v => setMv({ ...mv, [f.k]: v })} />
          : f.t === 'file' ? <View style={{ marginBottom: 12 }}><Text style={s.label}>{f.l}{f.req ? ' *' : ''}</Text>
              <TouchableOpacity style={[s.input, { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }]} onPress={() => docMenu(f)}>
                <Text style={{ color: mv[f.k]?.uri || (mf !== 'new' && mf[f.k + '_url']) ? C.ok : '#8a96a8', fontSize: 14, flex: 1 }}>
                  {mv[f.k]?.uri ? 'Photo selected (tap to change)' : (mf !== 'new' && mf[f.k + '_url']) ? 'Uploaded ✓ (tap to replace)' : 'Attach photo (camera / gallery)'}
                </Text><Ionicons name="attach-outline" size={20} color={C.brand} />
              </TouchableOpacity></View>
          : <Input label={f.l + (f.req ? ' *' : '')} multiline={f.t === 'textarea'} keyboardType={f.t === 'number' ? 'numeric' : 'default'} value={mv[f.k] == null ? '' : String(mv[f.k])}
              placeholder={f.t === 'datetime' ? 'YYYY-MM-DD HH:MM' : f.t === 'time' ? 'HH:MM' : ''} onChangeText={t => setMv({ ...mv, [f.k]: t })} />}
        </View>))}
      <Btn title="Save" onPress={saveMod} /><Btn kind="ghost" title="Cancel" onPress={() => { setMf(null); setMv({}); }} />
    </ScrollView>
  ) : (
    <View style={{ flex: 1 }}>
      <TouchableOpacity onPress={() => { setMn(null); setMm(null); }} style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 6 }}><Ionicons name="chevron-back" size={20} color={C.brand} /><Text style={{ color: C.brand, fontWeight: '600' }}>All sections</Text></TouchableOpacity>
      <Text style={s.h}>{mm.title}</Text>
      {mm.canCreate && <Btn icon="add" title="Add new" onPress={() => { setMv(Object.fromEntries(mm.fields.filter(f => f.default !== undefined && !f.system).map(f => [f.k, f.default]))); setMf('new'); }} style={{ marginBottom: 8 }} />}
      {mr.length === 0 && <Empty text="Nothing here yet." />}
      <FlatList data={mr} keyExtractor={x => String(x.id)} contentContainerStyle={{ paddingBottom: 24 }} renderItem={({ item }) => {
        const fileFields = mm.fields.filter(f => f.t === 'file'), upFiles = fileFields.filter(f => item[f.k + '_url']), missFiles = fileFields.filter(f => !item[f.k + '_url']);
        return (
        <TouchableOpacity style={s.card} activeOpacity={mm.ownerEdit.length ? 0.8 : 1}
          onPress={() => { if (mm.ownerEdit.length) { setMv(Object.fromEntries(mm.fields.filter(f => mm.ownerEdit.includes(f.k) && f.t !== 'file').map(f => [f.k, item[f.k]]))); setMf(item); } }}>
          {mm.fields.map(f => { const v = showVal(f, item); if (v == null) return null;
            return <View key={f.k} style={{ marginBottom: 6 }}><Text style={{ color: C.muted, fontSize: 12 }}>{f.l}</Text>
              {f.t === 'select' && ['status', 'stage', 'priority'].includes(f.k) ? <Badge text={v} /> : <Text style={{ color: C.ink, fontSize: 15 }}>{v}</Text>}</View>; })}
          {fileFields.length === 1 && upFiles.map(f => (
            <TouchableOpacity key={f.k} onPress={() => Linking.openURL(absUrl(item[f.k + '_url']))} style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 6 }}>
              <Ionicons name="document-attach-outline" size={18} color={C.brand} /><Text style={{ color: C.brand, fontWeight: '700', marginLeft: 6 }}>View {f.l}</Text></TouchableOpacity>))}
          {fileFields.length > 1 && (
            <View style={{ marginTop: 4, marginBottom: 6, paddingTop: 8, borderTopWidth: 1, borderTopColor: C.line }}>
              <Text style={{ color: C.ink, fontWeight: '700', fontSize: 13, marginBottom: 4 }}>Documents: {upFiles.length} / {fileFields.length} uploaded</Text>
              {upFiles.map(f => (
                <TouchableOpacity key={f.k} onPress={() => Linking.openURL(absUrl(item[f.k + '_url']))} style={{ flexDirection: 'row', alignItems: 'center', marginVertical: 2 }}>
                  <Ionicons name="checkmark-circle" size={16} color={C.ok} /><Text style={{ color: C.brand, fontWeight: '600', marginLeft: 6, fontSize: 13 }}>{f.l} (View)</Text></TouchableOpacity>))}
              {missFiles.length > 0 && <Text style={{ color: C.muted, fontSize: 12, marginTop: 4 }}>Pending ({missFiles.length}): {missFiles.map(f => f.l).join(', ')}</Text>}
            </View>)}
          {mm.ownerEdit.length > 0 && <Text style={{ color: C.brand, fontWeight: '600', marginTop: 2 }}>Tap to update</Text>}
        </TouchableOpacity>); }} />
    </View>);

  async function pickPhoto(kind) {
    try {
      const perm = kind === 'camera' ? await ImagePicker.requestCameraPermissionsAsync() : await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) return Alert.alert('Permission needed', kind === 'camera' ? 'Allow camera access to take your photo.' : 'Allow photo access to choose your photo.');
      const opts = { allowsEditing: true, aspect: [1, 1], quality: 0.6, mediaTypes: ['images'] };
      const r = kind === 'camera' ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
      if (r.canceled || !r.assets || !r.assets[0]) return;
      setPhotoBusy(true);
      const f = new FormData(); f.append('photo', await (await fetch(r.assets[0].uri)).blob(), 'photo.jpg');
      const j = await call('/profile/photo', { method: 'POST', body: f });
      setProf(p => ({ ...(p || {}), photo_url: j.photo_url }));
    } catch (e) { Alert.alert('Could not update photo', e.message); }
    setPhotoBusy(false);
  }
  const photoMenu = () => Alert.alert('Profile photo', 'Add your photo so your team can recognise you.', [
    { text: 'Take a photo', onPress: () => pickPhoto('camera') }, { text: 'Choose from gallery', onPress: () => pickPhoto('gallery') }, { text: 'Cancel', style: 'cancel' }]);
  async function saveProf() {
    try { setProf(await call('/profile', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(pv) })); setPe(false); Alert.alert('Saved', 'Your contact details are updated.'); }
    catch (e) { Alert.alert('Could not save', e.message); }
  }
  async function setOfficeHere() {
    if (!myOff) return Alert.alert('No office', 'No office is assigned to you. Assign one in the web panel first.');
    try {
      setOffBusy(true);
      const p = await Location.requestForegroundPermissionsAsync();
      if (p.status !== 'granted') return Alert.alert('Location needed', 'Allow location access and try again.');
      const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.BestForNavigation });
      const { latitude: lat, longitude: lng, accuracy } = pos.coords;
      if (accuracy > 50) return Alert.alert('GPS is not accurate yet', `Accuracy is ${Math.round(accuracy)} m. Stand near a window or outside, wait a few seconds and try again.`);
      Alert.alert('Set office here?', `"${myOff.name}" will be saved at ${lat.toFixed(5)}, ${lng.toFixed(5)} (accuracy ${Math.round(accuracy)} m). Everyone's attendance is checked against this point.`, [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Save', onPress: async () => {
          try { const o = await call('/offices/' + myOff.id, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: myOff.name, lat, lng, radius_m: myOff.radius_m }) });
            setMyOff({ ...myOff, lat: o.lat, lng: o.lng }); Alert.alert('Done', 'Office location updated. Try checking in again.'); }
          catch (e) { Alert.alert('Could not save', e.message); } } }]);
    } catch (e) { Alert.alert('Could not get location', e.message); } finally { setOffBusy(false); }
  }
  const P = prof || {};
  const fmtJoin = v => (v ? new Date(v + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' }) : null);
  const acctScreen = (
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: 30 }}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await loadProfile(); setRefreshing(false); }} tintColor={C.brand} />}>
      <View style={{ alignItems: 'center', marginVertical: 14 }}>
        <TouchableOpacity activeOpacity={0.85} onPress={photoMenu} disabled={photoBusy}>
          <Avatar uri={P.photo_url} name={P.name || user.name} size={104} />
          <View style={s.camBadge}>{photoBusy ? <ActivityIndicator size="small" color="#fff" /> : <Ionicons name="camera" size={16} color="#fff" />}</View>
        </TouchableOpacity>
        <Text style={{ fontSize: 21, fontWeight: '800', color: C.ink, marginTop: 12 }}>{P.name || user.name}</Text>
        <Text style={{ color: C.muted, marginTop: 2 }}>{[P.emp_code, P.designation].filter(Boolean).join('  |  ')}</Text>
        <View style={{ marginTop: 8 }}><Badge text={user.is_owner ? 'Main admin' : user.role} /></View>
        <TouchableOpacity onPress={photoMenu}><Text style={{ color: C.brand, fontWeight: '700', marginTop: 10 }}>{P.photo_url ? 'Change photo' : 'Add your photo'}</Text></TouchableOpacity>
      </View>
      {!prof && (profErr ? <View style={s.card}><Text style={{ color: C.bad }}>{profErr}</Text><Btn kind="ghost" title="Try again" onPress={loadProfile} style={{ marginTop: 8 }} /></View> : <ActivityIndicator color={C.brand} style={{ marginVertical: 16 }} />)}
      {prof ? <>
        <PSection title="Basic Details" right={!pe ? <TouchableOpacity onPress={() => { setPv({ phone: P.phone || '', emergency_name: P.emergency_name || '', emergency_phone: P.emergency_phone || '' }); setPe(true); }}><Ionicons name="create-outline" size={22} color="#fff" /></TouchableOpacity> : null}>
          <PField l="Full Name" v={P.name} /><PField l="Employee ID" v={P.emp_code} /><PField l="Email" v={P.email} />
          {pe ? <>
            <Input label="Contact No." keyboardType="phone-pad" value={pv.phone} onChangeText={t => setPv({ ...pv, phone: t })} />
            <Input label="Emergency contact name" value={pv.emergency_name} onChangeText={t => setPv({ ...pv, emergency_name: t })} />
            <Input label="Emergency contact phone" keyboardType="phone-pad" value={pv.emergency_phone} onChangeText={t => setPv({ ...pv, emergency_phone: t })} />
            <Btn title="Save" onPress={saveProf} /><Btn kind="ghost" title="Cancel" onPress={() => setPe(false)} />
          </> : <PField l="Contact No." v={P.phone} />}
          <PField l="Role" v={cap(P.role)} /><PField l="Status" v={cap(P.status)} />
        </PSection>
        <PSection title="Work Details">
          <PField l="Department" v={P.department} /><PField l="Designation" v={P.designation} /><PField l="Office" v={P.office} />
          <PField l="Reporting Manager" v={P.manager_name} /><PField l="Joining Date" v={fmtJoin(P.join_date)} />
          <PField l="Shift" v={P.shift_name ? `${P.shift_name} (${P.shift_start} - ${P.shift_end})` : null} /><PField l="Field Staff" v={P.is_field_staff ? 'Yes' : 'No'} />
        </PSection>
        {!pe && <PSection title="Emergency Contact"><PField l="Name" v={P.emergency_name} /><PField l="Phone" v={P.emergency_phone} /></PSection>}
        <PSection title="Bank Details"><PField l="Bank" v={P.bank_name} /><PField l="Account Number" v={P.bank_account} /><PField l="IFSC" v={P.ifsc} /></PSection>
      </> : null}
      {user.role === 'admin' && access ? <View style={s.card}><Text style={s.cardT}>Admin and HR access</Text>
        {[['Admins', 'admin'], ['HR accounts', 'hr']].map(([l, k]) => <View key={k} style={{ marginBottom: 8 }}><View style={s.line}><Text style={{ color: C.muted }}>{l}</Text><Text style={{ color: C.ink, fontWeight: '700' }}>{access.used[k]} of {access.limits[k]} used</Text></View>
          <View style={s.track}><View style={[s.fill, { width: `${access.limits[k] ? Math.min(100, access.used[k] / access.limits[k] * 100) : 100}%`, backgroundColor: access.used[k] >= access.limits[k] ? C.bad : C.brand }]} /></View></View>)}
        <Text style={{ color: C.muted, fontSize: 12.5 }}>Give or remove access on the web: Access and roles. The limits are set by your software provider.</Text></View> : null}
      {user.role === 'admin' ? <View style={s.card}><Text style={s.cardT}>Office location</Text>
        <Text style={{ color: C.muted, marginBottom: 10 }}>{myOff ? `${myOff.name}: ${Number(myOff.lat).toFixed(5)}, ${Number(myOff.lng).toFixed(5)} (limit ${myOff.radius_m} m)` : 'No office assigned to you.'}</Text>
        <Btn title={offBusy ? 'Getting location...' : 'Set my current location as office'} onPress={setOfficeHere} disabled={offBusy || !myOff} />
        <Text style={{ color: C.muted, fontSize: 12.5, marginTop: 6 }}>Stand inside the office with GPS on, then tap. Employees are checked against this point.</Text></View> : null}
      <View style={s.card}><Text style={s.cardT}>Change password</Text>
        <Input label="Current password" secureTextEntry value={op} onChangeText={setOp} />
        <Input label="New password" placeholder="At least 8 characters" secureTextEntry value={np} onChangeText={setNp} />
        <Btn title="Update password" onPress={changePw} /></View>
      {!PROD_API && <View style={s.card}><Text style={s.cardT}>Server</Text><Text style={{ color: C.muted }}>{API}</Text></View>}
      <TouchableOpacity style={[s.card, { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }]} onPress={() => openDoc('/privacy.html', 'Privacy Policy')}>
        <Text style={{ fontWeight: '700', color: C.ink }}>Privacy Policy</Text>
        <Ionicons name="open-outline" size={18} color={C.brand} />
      </TouchableOpacity>
      <TouchableOpacity style={[s.card, { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }]} onPress={() => openDoc('/terms.html', 'Terms of Service')}>
        <Text style={{ fontWeight: '700', color: C.ink }}>Terms of Service</Text>
        <Ionicons name="open-outline" size={18} color={C.brand} />
      </TouchableOpacity>
      <Btn kind="ghost" icon="log-out-outline" title="Log out" onPress={logout} style={{ marginTop: 6 }} />
    </ScrollView>);

  const TABS = isMgr ? [['home', 'Home', 'home'], ['dash', 'Dashboard', 'stats-chart'], ['leave', 'Leave', 'calendar'], ['pay', 'Payslips', 'wallet'], ['more', 'More', 'grid'], ['acct', 'Profile', 'person']]
    : [['home', 'Home', 'home'], ['leave', 'Leave', 'calendar'], ['pay', 'Payslips', 'wallet'], ['more', 'More', 'grid'], ['acct', 'Profile', 'person']];
  const TITLE = { home: 'Home', dash: 'Dashboard', leave: 'Leave', pay: 'Payslips', more: 'More', acct: 'Profile' };
  const menuList = ENTRIES.filter(e => e.title.toLowerCase().includes(dq.trim().toLowerCase()));
  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <View style={s.topbar}>
        <TouchableOpacity onPress={openDrawer} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}><Ionicons name="menu" size={30} color={C.ink} /></TouchableOpacity>
        <Text style={{ flex: 1, textAlign: 'center', fontSize: 18, fontWeight: '800', color: C.ink }}>{tab === 'home' && attOpen ? 'Attendance' : TITLE[tab]}</Text>
        <TouchableOpacity onPress={() => { if (attOpen) closeAtt(); setTab('acct'); }}><Avatar uri={prof && prof.photo_url} name={user.name} size={34} /></TouchableOpacity>
      </View>
      <View style={{ flex: 1, paddingHorizontal: 18, paddingTop: 12 }}>
        {tab === 'home' ? (attOpen ? attScreen : homeScreen) : tab === 'dash' ? dashScreen : tab === 'leave' ? leaveScreen : tab === 'pay' ? payScreen : tab === 'more' ? moreScreen : acctScreen}
      </View>
      <View style={[s.tabbar, { paddingBottom: Math.max(ins.bottom, 12) }]}>{TABS.map(([k, l, ic]) => (
        <TouchableOpacity key={k} style={s.tabItem} onPress={() => { if (k !== 'home' && attOpen) closeAtt(); setTab(k); if (k === 'more') { setMn(null); setMm(null); setMf(null); } }}>
          <Ionicons name={tab === k ? ic : ic + '-outline'} size={23} color={tab === k ? C.brand : '#8a96a8'} />
          <Text style={{ fontSize: isMgr ? 10.5 : 11.5, marginTop: 2, color: tab === k ? C.brand : '#8a96a8', fontWeight: tab === k ? '700' : '500' }}>{l}</Text>
        </TouchableOpacity>))}</View>

      {drawer && (
        <View style={StyleSheet.absoluteFill}>
          <TouchableOpacity activeOpacity={1} style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0,0,0,0.45)' }]} onPress={() => closeDrawer()} />
          <Animated.View style={[s.drawer, { width: DW, transform: [{ translateX: slide }] }]}>
            <TouchableOpacity activeOpacity={0.9} style={s.dhead} onPress={() => closeDrawer(() => goEntry('profile'))}>
              <Avatar uri={prof && prof.photo_url} name={user.name} size={78} style={{ borderWidth: 2, borderColor: 'rgba(255,255,255,0.8)' }} />
              <Text style={{ color: '#fff', fontSize: 18, fontWeight: '800', marginTop: 10, textAlign: 'center' }}>{user.name}</Text>
              <Text style={{ color: '#d6eef5', marginTop: 2 }}>{prof ? prof.emp_code : ''}</Text>
              <Text style={{ color: '#d6eef5', fontSize: 13, textAlign: 'center' }}>{prof ? [prof.designation, prof.department].filter(Boolean).join(', ') : cap(user.role)}</Text>
            </TouchableOpacity>
            <View style={s.dsearch}><Ionicons name="search" size={20} color={C.muted} />
              <TextInput placeholder="Search" placeholderTextColor="#8a96a8" value={dq} onChangeText={setDq} style={{ flex: 1, marginLeft: 8, paddingVertical: 10, color: C.ink, fontSize: 15 }} />
              {dq ? <TouchableOpacity onPress={() => setDq('')}><Ionicons name="close-circle" size={20} color="#8a96a8" /></TouchableOpacity> : null}</View>
            <ScrollView keyboardShouldPersistTaps="handled" style={{ flex: 1 }}>
              {menuList.map(e => (
                <TouchableOpacity key={e.id} style={s.drow} onPress={() => closeDrawer(() => goEntry(e.id))}>
                  <Ionicons name={e.icon} size={22} color={C.brand} /><Text style={{ marginLeft: 16, fontSize: 15.5, color: C.ink, flex: 1 }}>{e.title}</Text>
                  {pinned.includes(e.id) ? <Ionicons name="bookmark" size={14} color="#b8c4d2" /> : null}
                </TouchableOpacity>))}
              {menuList.length === 0 && <Empty text={`Nothing found for "${dq}"`} />}
            </ScrollView>
            <Btn icon="log-out-outline" title="LOGOUT" onPress={() => closeDrawer(logout)} style={{ margin: 14, marginBottom: Platform.OS === 'ios' ? 30 : 18 }} />
          </Animated.View>
        </View>)}

      <Modal visible={picker} animationType="slide" transparent onRequestClose={() => setPicker(false)}>
        <View style={s.mback}><View style={[s.msheet, { paddingBottom: 28 + ins.bottom }]}>
          <Text style={[s.h, { marginBottom: 4 }]}>Add or remove tiles</Text>
          <Text style={{ color: C.muted, marginBottom: 10 }}>Tiles you pick show on your Home screen.</Text>
          <ScrollView style={{ flexGrow: 0 }}>
            {ENTRIES.filter(e => e.id !== 'home' && e.id !== 'password').map(e => { const on = pinned.includes(e.id); return (
              <TouchableOpacity key={e.id} style={s.drow} onPress={() => togglePin(e.id)}>
                <Ionicons name={e.icon} size={22} color={C.brand} /><Text style={{ flex: 1, marginLeft: 16, color: C.ink, fontSize: 15.5 }}>{e.title}</Text>
                <Ionicons name={on ? 'checkmark-circle' : 'add-circle-outline'} size={26} color={on ? C.ok : C.muted} /></TouchableOpacity>); })}
          </ScrollView>
          <Btn title="Done" onPress={() => setPicker(false)} style={{ marginTop: 10 }} />
        </View></View>
      </Modal>
      <Modal visible={bgAsk} animationType="fade" transparent onRequestClose={() => setBgAsk(false)}>
        <View style={[s.mback, { justifyContent: 'center', padding: 22 }]}>
          <View style={[s.card, { marginBottom: 0, borderRadius: 20, padding: 20 }]}>
            <Ionicons name="navigate-circle" size={38} color={C.brand} />
            <Text style={[s.h, { fontSize: 20, marginTop: 10, marginBottom: 8 }]}>Background location access</Text>
            <Text style={{ color: C.muted, lineHeight: 20, marginBottom: 14 }}>
              Rudifyy collects location data to enable field duty tracking and route logs for your office even when the app is closed or not in use, while Duty tracking is turned ON.
            </Text>
            <Text style={{ color: C.muted, fontSize: 13, marginBottom: 16 }}>
              You can switch Duty tracking off anytime from the Home screen.
            </Text>
            <Btn title="Continue" onPress={allowBgTrack} />
            <Btn kind="ghost" title="Not now" onPress={() => setBgAsk(false)} />
          </View>
        </View>
      </Modal>
    </View>);
}

const s = StyleSheet.create({
  c: { flex: 1, padding: 20, paddingTop: TOP, backgroundColor: C.bg },
  h: { fontSize: 24, fontWeight: '800', marginBottom: 12, color: C.ink },
  section: { fontSize: 16, fontWeight: '700', color: C.ink, marginTop: 20, marginBottom: 10 },
  label: { color: C.muted, fontSize: 13, fontWeight: '600', marginBottom: 6 },
  input: { backgroundColor: '#fff', paddingHorizontal: 14, paddingVertical: 13, borderRadius: 12, borderWidth: 1, borderColor: '#cfd8e3', color: C.ink, fontSize: 15 },
  btn: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', paddingVertical: 14, borderRadius: 12, marginVertical: 5 },
  btnT: { fontWeight: '700', fontSize: 15 },
  card: { backgroundColor: '#fff', padding: 16, borderRadius: 16, marginBottom: 12, borderWidth: 1, borderColor: C.line },
  cardT: { fontSize: 16, fontWeight: '700', color: C.ink, marginBottom: 12 },
  hero: { backgroundColor: C.brand, borderRadius: 22, padding: 20 },
  heroStatus: { flexDirection: 'row', alignItems: 'center', backgroundColor: 'rgba(255,255,255,0.14)', padding: 12, borderRadius: 14, marginTop: 16 },
  stat: { flex: 1, marginBottom: 0 }, statN: { fontSize: 26, fontWeight: '800', color: C.ink }, statL: { color: C.muted, fontSize: 13, marginTop: 2 },
  chip: { paddingVertical: 9, paddingHorizontal: 14, borderRadius: 18, backgroundColor: '#e4eaf0', marginRight: 8, marginBottom: 8 },
  segment: { flexDirection: 'row', backgroundColor: '#e4eaf0', borderRadius: 14, padding: 4, marginBottom: 14 },
  segItem: { flex: 1, alignItems: 'center', paddingVertical: 10, borderRadius: 11 }, segOn: { backgroundColor: '#fff' },
  bal: { width: 150, backgroundColor: '#fff', borderRadius: 16, padding: 14, marginRight: 10, borderWidth: 2, borderColor: C.line },
  track: { height: 10, backgroundColor: '#e4eaf0', borderRadius: 6, marginTop: 10, overflow: 'hidden' }, fill: { height: 10, backgroundColor: C.brand, borderRadius: 6 },
  line: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 6 },
  tile: { flex: 1, marginBottom: 12 }, tileIco: { width: 42, height: 42, borderRadius: 12, backgroundColor: C.tint, alignItems: 'center', justifyContent: 'center' },
  avatar: { width: 84, height: 84, borderRadius: 42, backgroundColor: C.brand, alignItems: 'center', justifyContent: 'center' },
  arrow: { width: 40, height: 40, borderRadius: 20, backgroundColor: '#fff', borderWidth: 1, borderColor: C.line, alignItems: 'center', justifyContent: 'center' },
  mini: { minWidth: 62, paddingVertical: 7, paddingHorizontal: 10, borderRadius: 12, marginRight: 8, marginBottom: 8, alignItems: 'center' },
  wd: { width: '14.2857%', textAlign: 'center', color: C.muted, fontSize: 12, fontWeight: '700', marginBottom: 6 },
  cellBox: { width: '14.2857%', aspectRatio: 1, padding: 2 },
  cell: { flex: 1, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  dot: { position: 'absolute', top: 4, right: 5, width: 6, height: 6, borderRadius: 3, backgroundColor: '#e0a526' },
  dt: { width: 50, alignItems: 'center', borderRadius: 12, backgroundColor: '#e6f3f8', paddingVertical: 6 },
  tabbar: { flexDirection: 'row', backgroundColor: '#fff', borderTopWidth: 1, borderTopColor: C.line, paddingTop: 8, paddingBottom: Platform.OS === 'ios' ? 26 : 12 },
  tabItem: { flex: 1, alignItems: 'center' },
  logo: { width: 52, height: 52, borderRadius: 16, backgroundColor: '#7fe0f2', alignItems: 'center', justifyContent: 'center' },
  sheet: { flex: 1, backgroundColor: '#fff', borderTopLeftRadius: 30, borderTopRightRadius: 30 },
  or: { flexDirection: 'row', alignItems: 'center', marginVertical: 16 }, orLine: { flex: 1, height: 1, backgroundColor: C.line },
  gbtn: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', paddingVertical: 14, borderRadius: 12, borderWidth: 1, borderColor: '#cfd8e3', backgroundColor: '#fff' },
  camTop: { position: 'absolute', top: TOP, left: 0, right: 0, alignItems: 'center' }, camTitle: { color: '#fff', fontSize: 20, fontWeight: '800' }, camHint: { color: '#e6f2f6', marginTop: 4 },
  oval: { position: 'absolute', alignSelf: 'center', top: '24%', width: 240, height: 320, borderRadius: 160, borderWidth: 3, borderColor: 'rgba(255,255,255,0.75)' },
  camBar: { position: 'absolute', bottom: 44, left: 0, right: 0, alignItems: 'center' },
  shutter: { width: 76, height: 76, borderRadius: 38, borderWidth: 4, borderColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  shutterIn: { width: 58, height: 58, borderRadius: 29, backgroundColor: '#fff' },
  topbar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingTop: TOP, paddingBottom: 10, paddingHorizontal: 18, backgroundColor: '#fff', borderBottomWidth: 1, borderBottomColor: C.line },
  drawer: { position: 'absolute', left: 0, top: 0, bottom: 0, backgroundColor: '#fff', shadowColor: '#000', shadowOpacity: 0.3, shadowRadius: 12, elevation: 16 },
  dhead: { backgroundColor: C.brand, alignItems: 'center', paddingTop: TOP + 8, paddingBottom: 18, paddingHorizontal: 14 },
  dsearch: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#eef1f5', borderRadius: 12, marginHorizontal: 14, marginVertical: 12, paddingHorizontal: 12 },
  drow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 14, paddingHorizontal: 18, borderBottomWidth: 1, borderBottomColor: '#eef1f5' },
  gtile: { backgroundColor: '#fff', borderRadius: 16, borderWidth: 1, borderColor: C.line, alignItems: 'center', paddingTop: 22, paddingBottom: 10, paddingHorizontal: 6, minHeight: 118 },
  gbadge: { position: 'absolute', top: -8, right: -4, backgroundColor: '#ef6f4b', borderRadius: 11, minWidth: 28, paddingHorizontal: 7, paddingVertical: 2, alignItems: 'center', zIndex: 2 },
  gbadgeT: { color: '#fff', fontSize: 12, fontWeight: '800' },
  gname: { backgroundColor: '#e6f2f6', borderRadius: 10, paddingVertical: 5, paddingHorizontal: 6, marginTop: 12, alignSelf: 'stretch', minHeight: 36, justifyContent: 'center' },
  gnameT: { color: C.dark, fontSize: 12.5, fontWeight: '600', textAlign: 'center' },
  plus: { width: 34, height: 34, borderRadius: 17, backgroundColor: C.ink, alignItems: 'center', justifyContent: 'center' },
  mback: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' },
  msheet: { backgroundColor: '#fff', borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, paddingBottom: 28, maxHeight: '85%' },
  psec: { backgroundColor: '#fff', borderRadius: 14, borderWidth: 1, borderColor: C.line, marginBottom: 14, overflow: 'hidden' },
  pbar: { backgroundColor: '#333', paddingVertical: 14, alignItems: 'center', justifyContent: 'center' },
  pbarT: { color: '#fff', fontSize: 16, fontWeight: '700' },
  pl: { color: C.muted, fontSize: 14 }, pv: { color: C.ink, fontSize: 16, marginTop: 2 },
  camBadge: { position: 'absolute', right: 0, bottom: 2, width: 32, height: 32, borderRadius: 16, backgroundColor: C.ink, borderWidth: 2, borderColor: '#fff', alignItems: 'center', justifyContent: 'center' } });
