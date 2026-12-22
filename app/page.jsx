'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { LogoStamp } from '../components/logo-stamp';
import { ThothMark } from '../components/thoth-mark';
import { TalkingAvatar } from '../components/talking-avatar.jsx';
import { VaultPanel } from '../components/vault-panel.jsx';
import { OwnerOffice } from '../components/owner-office.jsx';
import { AgentCouncil, AgentFigure } from '../components/agent-council.jsx';
import { InventorStudio } from '../components/inventor-studio.jsx';
import { KeeperStudio } from '../components/keeper-studio.jsx';
import { MissionControl } from '../components/mission-control.jsx';
import { AgentTasks } from '../components/agent-tasks.jsx';
import { rmsLevel } from '../lib/talking-avatar.js';
import { AGENT_CHIPS, detectAgentIntent, sanitizePlan, sanitizeAction, demoAgentPlan } from '../lib/agent.js';
import { runJsSandboxed } from '../lib/js-sandbox.js';
import { needsWebSearch } from '../lib/search.js';
import { classifySpecialty, routeForAgent } from '../lib/agent-council.js';
import { sanitizeDayPlan, formatDayPlan } from '../lib/day.js';
import { isIcsText, icsToDayNotes } from '../lib/ics.js';
import { openingGreeting, OPENING_HEADLINE, OPENING_INTRO } from '../lib/greeting.js';
import { chunkForSpeech, cleanForSpeech, normalizationGain, BROWSER_CHUNK_CHARS, THOTH_VOICE_PROFILE } from '../lib/voice-output.js';
import { greetingDecision, tapStartsOwnVoice, micErrorMessage, isFatalMicError, voiceInputPath, pickRecorderMime, shouldStopRecording, SPEECH_RMS_THRESHOLD } from '../lib/voice-start.js';

const SAMPLE_INBOX = `From: Maria Chen <maria@brightpath.example>
Subject: Q3 launch review — need your sign-off today
Hi Jay, the launch deck is ready. Please review and approve the final slides before our 2:00 PM review call. The client deadline is Friday, and this is urgent — they need the signed agreement by tomorrow.

From: Devon Blake <devon@supplier.example>
Subject: Invoice #1042 due
Friendly reminder: invoice #1042 for $480 is due tomorrow. Please pay or let me know if there is an issue. Can you reply to confirm?

From: Coach Rivera <rivera@wellness.example>
Subject: Saturday session + your goals
Confirming our session Saturday at 9:00 AM. Please reply to confirm, and bring your updated personal goals list. Also, book your follow-up before the end of the month.

Calendar notes:
9:30 AM team standup — bring yesterday's numbers
12:00 PM lunch with Sam — discuss the new hire
4:30 PM dentist appointment
Call the bank about the business account this afternoon
Prepare the customer thank-you messages before 5:00 PM`;

const STORAGE_KEY = 'thoth-projects-v1';
const CONVERSATIONS_KEY = 'thoth-conversations-v1';
const USAGE_KEY = 'thoth-usage-v1';
const WAITLIST_KEY = 'thoth-waitlist-v1';
const SIGNUP_KEY = 'thoth-signup-v1';
const ACCOUNT_KEY = 'thoth-account-v1';
const OWNER_ACCESS_KEY = 'thoth-owner-access-v1'; // {email, expiresAt} only — the owner token itself is an HttpOnly cookie, never stored here
const VOICE_KEY = 'thoth-voice-on-v1';
const FREE_DAILY_LIMIT = 20;

const PLANS = [
    {
        key: 'seeker', name: 'Seeker', tagline: 'Begin the path', monthly: 0, annual: 0, cta: 'Current plan',
        features: ['Chat with all 7 chambers', '20 messages a day', 'Free account + cloud saving across devices', 'Starter questions & voice replies', 'Meet Thoth videos']
    },
    {
        key: 'scribe', name: 'Scribe', tagline: 'For writers & builders', monthly: 12, annual: 9, cta: 'Upgrade to Scribe', popular: true,
        features: ['Unlimited chat with live AI brain', 'Unlimited projects, cloud-saved', 'Codex memory across every chamber', 'Manuscript generation & export', 'Priority voice replies']
    },
    {
        key: 'polymath', name: 'Polymath', tagline: 'The full temple', monthly: 29, annual: 23, cta: 'Upgrade to Polymath',
        features: ['Everything in Scribe', 'Herald design & promotion tools', 'Geometer & Inventor deep labs', 'Higher generation limits', 'Early access to new chambers']
    }
];
const TYPES = ['Novel', 'Memoir', 'Spiritual book', 'Course', 'App idea'];
const CATEGORIES = ['Character', 'Place', 'Lore', 'Timeline', 'Theme', 'Note'];


const CHAMBERS = [
    { key: 'speak', icon: '🗣', name: 'Speak with Thoth', desc: 'Everyday life & tasks', starters: ['Plan my day: ', 'Help me budget this month', 'Draft a text to: ', 'Compare the best options for: ', 'What should I cook tonight?', 'Search the latest on: '] },
    { key: 'scribe', icon: '✍️', name: 'The Scribe', desc: 'Writing & manuscript', starters: ['Help me outline my book', 'Give me a story idea', 'How do I write a strong opening?', 'Help me name my chapters'] },
    { key: 'codex', icon: '📜', name: 'Codex', desc: 'Memory & lore', starters: ['What should I put in my Codex?', 'Help me design a character', 'How do I keep my world consistent?'] },
    { key: 'alchemist', icon: '⚗️', name: 'The Alchemist', desc: 'Coding & building', starters: ['Help me plan an app', 'Explain this code idea simply', 'What should I build first?'] },
    { key: 'geometer', icon: '📐', name: 'The Geometer', desc: 'Sacred geometry & math', starters: ['Explain sacred geometry simply', 'What is the golden ratio?', 'Teach me a math pattern in nature'] },
    { key: 'inventor', icon: '🎬', name: 'The Inventor', desc: 'Creation — photos & video', starters: ['Render a photo of: ', 'Render a video of: ', 'Storyboard a 30-second promo for: '] },
    { key: 'herald', icon: '🔎', name: 'The Herald', desc: 'Fast web search — cited', starters: ['Search the web: ', 'What is happening today with: ', 'Find the best price for: '] }
];

const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);

function sampleProject() {
    return {
        id: uid(),
        title: 'The Thirteenth Wisdom',
        type: 'Spiritual book',
        premise: 'A seeker pieces together a hidden teaching from fragments left across a lifetime of small awakenings.',
        style: 'Warm, luminous, plain-spoken; short chapters that end with a practice.',
        arc: 'Fragmentation → remembrance → embodiment → offering',
        outline: '',
        chapters: [
            {
                id: uid(),
                title: 'Chapter 1: The First Fragment',
                summary: 'The seeker finds the first fragment and realises the teaching is personal.',
                content: ''
            }
        ],
        codex: [
            { id: uid(), name: 'The Seeker', category: 'Character', details: 'Ordinary life, extraordinary attention. Asks the questions the reader is asking.' },
            { id: uid(), name: 'The Fragments', category: 'Lore', details: 'Thirteen pieces of one teaching, each found in a different season of life.' }
        ],
        alchemist: { idea: '', style: '', context: '', output: '' },
        plans: [],
        updatedAt: Date.now()
    };
}

function blankProject(fields = {}) {
    return {
        id: uid(),
        title: fields.title || 'Untitled project',
        type: fields.type || 'Novel',
        premise: fields.premise || '',
        style: fields.style || '',
        arc: fields.arc || '',
        outline: '',
        chapters: [],
        codex: [],
        alchemist: { idea: '', style: '', context: '', output: '' },
        plans: [],
        updatedAt: Date.now()
    };
}

function wordCount(text) {
    return (text || '').trim() ? (text || '').trim().split(/\s+/).length : 0;
}


const CREATION_LIGHT_KEY = 'thoth-creation-light-v1';
// Jay's creation-light footage, named by content. Muted loops shown while
// Thoth thinks / searches / forges — never blocking the actual answer.
const CREATION_VIDEOS = {
    building: { src: '/videos/thoth-creating-building.mp4', poster: '/images/poster-thoth-creating-building.jpg', label: 'Thoth building — hands on the keys, code and design in light' },
    thinking: { src: '/videos/thoth-creating-thinking.mp4', poster: '/images/poster-thoth-creating-thinking.jpg', label: 'Thoth thinking — sacred geometry turning in gold light' },
    forging: { src: '/videos/thoth-creating-forging.mp4', poster: '/images/poster-thoth-creating-forging.jpg', label: 'Thoth forging — the armored keeper rising between the pyramids' },
    consulting: { src: '/videos/thoth-creating-consulting.mp4', poster: '/images/poster-thoth-creating-consulting.jpg', label: 'Thoth thinking it through in golden light' }
};
const CREATION_POOLS = {
    search: ['consulting', 'thinking'],
    agent: ['forging', 'building', 'consulting'],
    writing: ['consulting', 'thinking'],
    building: ['building', 'forging'],
    thinking: ['thinking', 'consulting', 'forging']
};
const CREATION_LINES = {
    search: ['🔎 Searching the web of knowledge…', 'Consulting distant scrolls…', 'Weighing the sources in the balance…', 'Bringing back what is true…'],
    agent: ['Working your task…', 'Hands in the light, work underway…', 'Building it step by step…', 'Almost there…'],
    writing: ['Writing it alive…', 'The Scribe dips his reed in light…', 'Words gathering like stars…', 'Shaping the next passage…'],
    building: ['The Alchemist is at the forge…', 'Turning idea into working form…', 'Code and design in golden light…', 'Assembling the creation…'],
    thinking: ['Thinking it through…', 'Turning the question in the light…', 'Working the answer…', 'Gathering what you need…']
};

function CreationLight({ context, settling = false }) {
    const [cinematic, setCinematic] = useState(false);
    const [lineIdx, setLineIdx] = useState(0);
    const [posterOnly, setPosterOnly] = useState(false);
    const video = CREATION_VIDEOS[context.video] || CREATION_VIDEOS.thinking;
    const lines = CREATION_LINES[context.kind] || CREATION_LINES.thinking;

    useEffect(() => {
        // Quick answers stay quick: the cinema only rises if Thoth is
        // still working after ~1.2s. It never delays the answer itself.
        const t = setTimeout(() => setCinematic(true), 1200);
        const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
        const conn = navigator.connection;
        const saver = conn?.saveData || /(^|-)2g$/.test(conn?.effectiveType || '');
        setPosterOnly(Boolean(reduced || saver));
        return () => clearTimeout(t);
    }, []);
    useEffect(() => {
        if (!cinematic) return undefined;
        const iv = setInterval(() => setLineIdx((i) => i + 1), 2400);
        return () => clearInterval(iv);
    }, [cinematic]);

    if (!cinematic && !settling) {
        return <p className="pl-12 text-sm text-stone-400" role="status">{context.status || lines[0]}</p>;
    }
    const line = context.status || lines[lineIdx % lines.length];
    return (
        <div className={`creation-light ml-12 max-w-[85%] sm:max-w-md ${settling ? 'creation-light-settling' : ''}`} role="status" aria-label={line}>
            <div className="creation-light-ring">
                {posterOnly ? (
                    <img src={video.poster} alt="" className="aspect-[16/10] w-full rounded-3xl object-cover" />
                ) : (
                    <video key={video.src} src={video.src} poster={video.poster} autoPlay muted loop playsInline preload="auto"
                        className="aspect-[16/10] w-full rounded-3xl bg-black object-cover" aria-label={video.label} />
                )}
                <div className="creation-light-veil" aria-hidden="true" />
                <div className="absolute inset-x-0 bottom-0 p-4">
                    <p key={line} className="creation-light-line font-display text-xl leading-snug text-amber-50 drop-shadow-[0_2px_10px_rgba(0,0,0,0.9)]">{line}</p>
                    <div className="creation-light-shimmer mt-3" aria-hidden="true"><span /></div>
                </div>
            </div>
        </div>
    );
}

export default function Page() {
    const [projects, setProjects] = useState([]);
    const [activeId, setActiveId] = useState(null);
    const [loaded, setLoaded] = useState(false);
    const [tab, setTab] = useState('manuscript');
    const [view, setView] = useState('chat');
    const [chamber, setChamber] = useState('speak');
    const [activeAgent, setActiveAgent] = useState(null);
    const [sidebarOpen, setSidebarOpen] = useState(false);
    const [goal, setGoal] = useState('');
    const [discernMsg, setDiscernMsg] = useState('');
    const [draft, setDraft] = useState({ title: '', type: 'Novel', premise: '', style: '', arc: '' });
    const [codexDraft, setCodexDraft] = useState({ name: '', category: 'Character', details: '' });
    const [codexSearch, setCodexSearch] = useState('');
    const [busy, setBusy] = useState('');
    const [notice, setNotice] = useState('');
    const [error, setError] = useState('');
    const [conversations, setConversations] = useState([]);
    const [activeChatId, setActiveChatId] = useState(null);
    const [copiedIdx, setCopiedIdx] = useState(null);
    const [usage, setUsage] = useState({ date: '', count: 0 });
    const [billing, setBilling] = useState('monthly');
    const [waitlistPlan, setWaitlistPlan] = useState(null);
    const [waitlistEmail, setWaitlistEmail] = useState('');
    const [waitlistDone, setWaitlistDone] = useState('');
    const [chatInput, setChatInput] = useState('');
    const [inventorPrompt, setInventorPrompt] = useState('');
    const [voiceOn, setVoiceOn] = useState(true);
    const [searchOn, setSearchOn] = useState(false);
    const [agentOn, setAgentOn] = useState(false);
    const [agentStatus, setAgentStatus] = useState('');
    const [registered, setRegistered] = useState(null);
    const [creationLightOn, setCreationLightOn] = useState(true);
    const [dayText, setDayText] = useState('');
    const [dayPlan, setDayPlan] = useState(null);
    const [daySaved, setDaySaved] = useState(false);
    const [settlingCtx, setSettlingCtx] = useState(null);
    const [streamingText, setStreamingText] = useState(null);
    const creationSpinRef = useRef(0);
    const lastCreationCtxRef = useRef(null);
    const [signup, setSignup] = useState({ name: '', email: '', phone: '', plan: 'seeker', goal: '', consent: false });
    const [signupErrors, setSignupErrors] = useState({});
    const [signupDone, setSignupDone] = useState(null);
    const audioRef = useRef(null);
    // Live voice level for the talking avatar's beak (analyser-fed).
    const mouthRef = useRef({ level: 0, at: 0 });
    const [listening, setListening] = useState(false);
    const [converseOn, setConverseOn] = useState(false);
    const [speaking, setSpeaking] = useState(false);
    // Auto-voice (Jay phone test): greeting attempts itself on load;
    // browsers that block audible autoplay unlock on the first tap
    // anywhere, and Thoth greets then — no button hunt.
    const [voiceUnlocked, setVoiceUnlocked] = useState(false);
    const [greetingState, setGreetingState] = useState('waiting'); // waiting|speaking|done|blocked
    const [voiceNotice, setVoiceNotice] = useState('');
    const audioCtxRef = useRef(null);
    const speechGenerationRef = useRef(0);
    const utteranceRef = useRef(null);
    // Same-voice lock (Jay 2026-12-21): the first voice that actually
    // speaks in a session is the voice for the whole session. The exact
    // browser voice object is cached so a later voiceschanged/list-order
    // change cannot swap the reply voice away from the opening; and if
    // the opening had to use browser fallback, replies stay on that same
    // browser voice instead of jumping to Aura mid-session.
    const browserVoiceRef = useRef(null);
    const voiceSourceRef = useRef(''); // '' | 'server' | 'browser'
    const speechPrimedRef = useRef(false);
    const greetedRef = useRef(false);
    const greetingBusyRef = useRef(false);
    const voiceOnRef = useRef(true);
    const converseRef = useRef(false);
    const recRef = useRef(null);
    const [account, setAccount] = useState(null); // { email, name, plan }
    const [authForm, setAuthForm] = useState({ name: '', email: '', password: '', goal: '' });
    const [authBusy, setAuthBusy] = useState(false);
    const [cloudStatus, setCloudStatus] = useState('');
    const [cloudChoice, setCloudChoice] = useState(false); // cloud copy awaits Load-vs-Keep choice
    const accountTokenRef = useRef('');
    const [ownerAccess, setOwnerAccess] = useState(null); // {email, expiresAt} verified owner-unlimited
    // Session AND owner token ride in HttpOnly cookies (never readable
    // by page JS); the custom header is the CSRF proof
    // cookie-authenticated calls need.
    const ownerHeaders = () => ({ 'x-thoth-request': '1' });
    const cloudReadyRef = useRef(false); // autosave only after sync direction is settled
    const pendingVaultRef = useRef(null);
    const firstSave = useRef(true);
    const activeChatIdRef = useRef(null);

    useEffect(() => {
        try {
            const raw = localStorage.getItem(STORAGE_KEY);
            const parsed = raw ? JSON.parse(raw) : null;
            if (Array.isArray(parsed) && parsed.length) {
                setProjects(parsed);
                setActiveId(parsed[0].id);
            } else {
                const seed = sampleProject();
                setProjects([seed]);
                setActiveId(seed.id);
            }
        } catch {
            const seed = sampleProject();
            setProjects([seed]);
            setActiveId(seed.id);
        }
        try {
            const savedChats = JSON.parse(localStorage.getItem(CONVERSATIONS_KEY) || '[]');
            if (Array.isArray(savedChats)) setConversations(savedChats.filter((c) => c && Array.isArray(c.messages)));
            const savedSignup = JSON.parse(localStorage.getItem(SIGNUP_KEY) || 'null');
            if (savedSignup && savedSignup.email) setRegistered(savedSignup);
            const savedUsage = JSON.parse(localStorage.getItem(USAGE_KEY) || 'null');
            const today = new Date().toISOString().slice(0, 10);
            if (savedUsage && savedUsage.date === today) setUsage(savedUsage);
            else setUsage({ date: today, count: 0 });
        } catch { /* keep in-memory defaults */ }
        // Owner rights restore: verify with the server (session cookie
        // + owner cookie) instead of trusting local state. A legacy
        // device still holding the token in localStorage presents it
        // once; the server re-issues it as an HttpOnly cookie and we
        // purge the stored copy. No one loses owner rights.
        try {
            const savedOwner = JSON.parse(localStorage.getItem(OWNER_ACCESS_KEY) || 'null');
            if (savedOwner && savedOwner.expiresAt > Date.now()) {
                fetch('/api/owner/session', {
                    headers: { 'x-thoth-request': '1', ...(savedOwner.token ? { 'X-Thoth-Owner-Token': savedOwner.token } : {}) }
                }).then((res) => res.json().catch(() => ({}))).then((data) => {
                    if (data?.ok && data.owner) {
                        setOwnerAccess({ email: data.email, expiresAt: data.expiresAt });
                        try { localStorage.setItem(OWNER_ACCESS_KEY, JSON.stringify({ email: data.email, expiresAt: data.expiresAt })); } catch { /* ignore */ }
                    } else {
                        try { localStorage.removeItem(OWNER_ACCESS_KEY); } catch { /* ignore */ }
                    }
                }).catch(() => { /* offline: owner door re-verifies next load */ });
            } else if (savedOwner) {
                try { localStorage.removeItem(OWNER_ACCESS_KEY); } catch { /* ignore */ }
            }
        } catch { /* owner door stays closed */ }
        try {
            // Special owner link /?owner=1: carries no secret, grants
            // nothing — it only opens Jay's owner door (sign in +
            // owner key prove rights). Strip the param after opening.
            const params = new URLSearchParams(window.location.search);
            if (params.get('owner') === '1') {
                setView('office');
                setSidebarOpen(true);
                params.delete('owner');
                const qs = params.toString();
                window.history.replaceState(null, '', window.location.pathname + (qs ? `?${qs}` : '') + window.location.hash);
            }
        } catch { /* plain load */ }
        try {
            if (localStorage.getItem(CREATION_LIGHT_KEY) === 'off') setCreationLightOn(false);
            if (localStorage.getItem(VOICE_KEY) === 'off') { setVoiceOn(false); voiceOnRef.current = false; }
        } catch { /* default on */ }
        setLoaded(true);
        // Warm the two most likely creation-light clips (metadata only)
        // after the seeker's first interaction — never on page load.
        const warm = () => {
            ['thinking', 'forging'].forEach((k) => {
                const link = document.createElement('link');
                link.rel = 'preload'; link.as = 'video'; link.href = CREATION_VIDEOS[k].src;
                document.head.appendChild(link);
            });
        };
        window.addEventListener('pointerdown', warm, { once: true });
        window.addEventListener('keydown', warm, { once: true });
        return () => { window.removeEventListener('pointerdown', warm); window.removeEventListener('keydown', warm); };
    }, []);

    useEffect(() => {
        if (!loaded) return;
        if (firstSave.current) {
            firstSave.current = false;
        }
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(projects));
        } catch {
            /* storage full/unavailable: keep working in memory */
        }
    }, [projects, loaded]);

    useEffect(() => {
        if (!loaded) return;
        try { localStorage.setItem(CONVERSATIONS_KEY, JSON.stringify(conversations.slice(0, 50))); } catch { /* storage unavailable */ }
    }, [conversations, loaded]);

    // ---- Accounts + cloud memory (8.0) ----
    // Local storage stays the working copy; the cloud vault is the copy
    // that follows the seeker across devices. Autosave never runs until
    // the sync direction is settled, so signing in on a second device
    // can never silently overwrite the first device's work.
    async function accountApi(body, legacyToken = '') {
        const res = await fetch('/api/account', {
            method: 'POST',
            headers: { 'content-type': 'application/json', 'x-thoth-request': '1', ...(legacyToken ? { authorization: `Bearer ${legacyToken}` } : {}) },
            body: JSON.stringify(body)
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || data.ok === false) throw new Error(data.error || 'Accounts could not be reached just now.');
        return data;
    }

    // Only non-secret sync state is stored on the device now; the
    // session itself is the HttpOnly cookie. The ref is just a
    // signed-in flag for guards (vault panel, cloud save).
    function rememberAccount(lastSavedAt) {
        accountTokenRef.current = 'cookie-session';
        try { localStorage.setItem(ACCOUNT_KEY, JSON.stringify({ lastSavedAt: lastSavedAt || null })); } catch { /* ignore */ }
    }

    function adoptVault(vault) {
        if (Array.isArray(vault.projects) && vault.projects.length) {
            setProjects(vault.projects);
            setActiveId(vault.projects.some((p) => p.id === vault.activeId) ? vault.activeId : vault.projects[0].id);
        }
        if (Array.isArray(vault.conversations)) setConversations(vault.conversations.filter((c) => c && Array.isArray(c.messages)));
        pendingVaultRef.current = null;
        setCloudChoice(false);
        cloudReadyRef.current = true;
        rememberAccount(vault.savedAt);
        setCloudStatus(`☁️ Cloud copy loaded${vault.savedAt ? ` (saved ${new Date(vault.savedAt).toLocaleString()})` : ''}. Autosave is on.`);
    }

    async function cloudSaveNow(projectsArg = projects, conversationsArg = conversations) {
        if (!accountTokenRef.current) return;
        setCloudStatus('☁️ Saving to your cloud…');
        try {
            const data = await accountApi({ action: 'save', projects: projectsArg, conversations: conversationsArg.slice(0, 50), activeId });
            cloudReadyRef.current = true;
            pendingVaultRef.current = null;
            setCloudChoice(false);
            rememberAccount(data.savedAt);
            setCloudStatus(`☁️ Saved to your cloud at ${new Date(data.savedAt).toLocaleTimeString()} — ${data.projects} project(s), ${data.conversations} conversation(s).`);
        } catch (e) {
            setCloudStatus(`⚠️ Cloud save failed: ${e.message} Your work is still saved in this browser.`);
        }
    }

    async function signInOrRegister(mode) {
        if (authBusy) return;
        setAuthBusy(true);
        setCloudStatus(mode === 'register' ? 'Creating your account…' : 'Signing in…');
        try {
            const data = await accountApi({ action: mode, name: authForm.name, email: authForm.email, password: authForm.password, goal: authForm.goal }, '');
            rememberAccount(null); // session cookie set by the server
            setAccount(data.profile);
            setTimeout(() => speakAloud(openingGreeting({ name: data.profile?.name || '' }), true), 400);
            setAuthForm({ name: '', email: '', password: '', goal: '' });
            if (mode === 'register' || !data.cloudSavedAt) {
                cloudReadyRef.current = true;
                setCloudStatus(mode === 'register'
                    ? '𓂀 Account created. Saving this device’s work to your cloud…'
                    : '𓂀 Welcome back. No cloud copy yet — saving this device’s work…');
                await cloudSaveNow();
            } else {
                const { vault } = await accountApi({ action: 'load' });
                const pristine = projects.length === 1 && projects[0].title === 'The Thirteenth Wisdom' && conversations.length === 0;
                if (vault && pristine) {
                    adoptVault(vault);
                } else if (vault) {
                    pendingVaultRef.current = vault;
                    setCloudChoice(true);
                    setCloudStatus(`☁️ A cloud copy from ${new Date(vault.savedAt).toLocaleString()} exists (${vault.projects?.length || 0} project(s)). Load it here, or keep this device’s work and replace the cloud copy. Nothing is overwritten until you choose.`);
                } else {
                    cloudReadyRef.current = true;
                    await cloudSaveNow();
                }
            }
        } catch (e) {
            setCloudStatus(`⚠️ ${e.message}`);
        } finally {
            setAuthBusy(false);
        }
    }

    async function signOut() {
        try { await accountApi({ action: 'logout' }); } catch { /* session may already be gone */ }
        accountTokenRef.current = '';
        cloudReadyRef.current = false;
        pendingVaultRef.current = null;
        setCloudChoice(false);
        setAccount(null);
        setOwnerAccess(null); // server clears session + owner cookies on logout
        try { localStorage.removeItem(ACCOUNT_KEY); localStorage.removeItem(OWNER_ACCESS_KEY); } catch { /* ignore */ }
        setCloudStatus('Signed out. Your work stays in this browser and in your cloud copy.');
    }

    // Owner rights: after the back-office gate proves signed-in
    // allowlisted email + owner key, mint the scoped unlimited token.
    async function activateOwnerAccess(ownerKey) {
        try {
            const res = await fetch('/api/owner/session', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', ...ownerHeaders() },
                body: JSON.stringify({ ownerKey })
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok || !data.ok) throw new Error(data.error || 'Owner rights could not be activated.');
            // Token itself is set by the server as an HttpOnly cookie;
            // only non-secret status is kept on the device.
            setOwnerAccess({ email: data.email, expiresAt: data.expiresAt });
            try { localStorage.setItem(OWNER_ACCESS_KEY, JSON.stringify({ email: data.email, expiresAt: data.expiresAt })); } catch { /* ignore */ }
            setNotice('👑 Owner rights active — unlimited, no subscription. Welcome home, Jay.');
        } catch (e) {
            setError(e.message || 'Owner rights could not be activated.');
        }
    }

    // Restore a signed-in session on load. Autosave resumes only if this
    // device was the last one to save; otherwise ask before overwriting.
    useEffect(() => {
        if (!loaded) return;
        let saved = null;
        try { saved = JSON.parse(localStorage.getItem(ACCOUNT_KEY) || 'null'); } catch { saved = null; }
        if (!saved) return;
        // Legacy devices still hold a localStorage token: present it
        // once, the server re-issues the session as an HttpOnly
        // cookie, and rememberAccount purges the stored token.
        accountApi({ action: 'me' }, saved.token || '').then(async (data) => {
            rememberAccount(saved.lastSavedAt);
            setAccount(data.profile);
            if (!data.cloudSavedAt) {
                cloudReadyRef.current = true;
                setCloudStatus('☁️ Signed in. Autosave to your cloud is on.');
            } else if (saved.lastSavedAt === data.cloudSavedAt) {
                cloudReadyRef.current = true;
                setCloudStatus(`☁️ Signed in — cloud copy saved ${new Date(data.cloudSavedAt).toLocaleString()}. Autosave is on.`);
            } else {
                const { vault } = await accountApi({ action: 'load' });
                if (vault) {
                    pendingVaultRef.current = vault;
                    setCloudChoice(true);
                    setCloudStatus(`☁️ Signed in. A cloud copy from ${new Date(vault.savedAt).toLocaleString()} is newer than this device’s last save. Load it, or keep this device’s work.`);
                }
            }
        }).catch(() => {
            accountTokenRef.current = '';
            try { localStorage.removeItem(ACCOUNT_KEY); } catch { /* ignore */ }
        });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [loaded]);

    // Debounced cloud autosave once sync direction is settled. 30s (was
    // 4s) plus a flush when the tab hides: the free KV tier allows only
    // 1,000 puts/day across all seekers, and 2026-12-17 that budget ran
    // out and blocked writes until reset. The server also skips puts
    // when the vault is unchanged. Local storage stays instant either way.
    useEffect(() => {
        if (!loaded || !account || !cloudReadyRef.current) return undefined;
        const t = setTimeout(() => { cloudSaveNow(projects, conversations); }, 30000);
        const flush = () => { if (document.visibilityState === 'hidden') cloudSaveNow(projects, conversations); };
        document.addEventListener('visibilitychange', flush);
        return () => { clearTimeout(t); document.removeEventListener('visibilitychange', flush); };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [projects, conversations, account, loaded]);

    useEffect(() => { activeChatIdRef.current = activeChatId; }, [activeChatId]);
    const activeConversation = conversations.find((c) => c.id === activeChatId) || null;
    const chat = activeConversation ? activeConversation.messages : [];

    function setChat(updater) {
        setConversations((prev) => {
            const existing = prev.find((c) => c.id === activeChatIdRef.current);
            if (existing) {
                return prev.map((c) => c.id === existing.id
                    ? { ...c, messages: typeof updater === 'function' ? updater(c.messages) : updater, updatedAt: Date.now() }
                    : c);
            }
            const messages = typeof updater === 'function' ? updater([]) : updater;
            if (!messages.length) return prev;
            const created = { id: uid(), title: messages.find((m) => m.role === 'seeker')?.text.slice(0, 48) || 'New conversation', chamber, messages, updatedAt: Date.now() };
            activeChatIdRef.current = created.id;
            setActiveChatId(created.id);
            return [created, ...prev];
        });
    }

    function newConversation() {
        activeChatIdRef.current = null;
        setActiveChatId(null);
        chooseChamber('speak');
    }

    function openConversation(c) {
        activeChatIdRef.current = c.id;
        setActiveChatId(c.id);
        setChamber(c.chamber || 'speak');
        setView('chat');
        setSidebarOpen(false);
    }

    function renameConversation(c) {
        const title = window.prompt('Rename this conversation', c.title);
        if (title && title.trim()) setConversations((prev) => prev.map((x) => x.id === c.id ? { ...x, title: title.trim().slice(0, 80) } : x));
    }

    function deleteConversation(c) {
        if (!window.confirm(`Delete conversation “${c.title}”?`)) return;
        setConversations((prev) => prev.filter((x) => x.id !== c.id));
        if (activeChatId === c.id) { activeChatIdRef.current = null; setActiveChatId(null); }
    }

    async function copyReply(text, idx) {
        try {
            await navigator.clipboard.writeText(text);
            setCopiedIdx(idx);
            setTimeout(() => setCopiedIdx(null), 1600);
        } catch { setError('Copy is not available in this browser.'); }
    }

    function joinWaitlist(e) {
        e.preventDefault();
        if (!waitlistEmail.trim() || !waitlistPlan) return;
        try {
            const saved = JSON.parse(localStorage.getItem(WAITLIST_KEY) || '[]');
            localStorage.setItem(WAITLIST_KEY, JSON.stringify([...saved, { plan: waitlistPlan, email: waitlistEmail.trim(), at: Date.now() }]));
        } catch { /* still confirm locally */ }
        setWaitlistDone(waitlistPlan);
    }

    const project = useMemo(() => projects.find((p) => p.id === activeId) || projects[0] || null, [projects, activeId]);

    const totalWords = useMemo(() => {
        if (!project) return 0;
        return (
            wordCount(project.outline) +
            project.chapters.reduce((sum, c) => sum + wordCount(c.content), 0) +
            wordCount(project.alchemist?.output)
        );
    }, [project]);

    function updateProject(patch) {
        if (!project) return;
        setProjects((prev) =>
            prev.map((p) => (p.id === project.id ? { ...p, ...patch, updatedAt: Date.now() } : p))
        );
    }

    function discern() {
        const text = goal.toLowerCase();
        const codeWords = ['app', 'website', 'software', 'code', 'tool', 'platform', 'saas', 'game', 'build a', 'startup'];
        const writeWords = ['book', 'novel', 'memoir', 'story', 'write', 'chapter', 'course', 'teach', 'spiritual', 'wisdom'];
        const codeScore = codeWords.filter((w) => text.includes(w)).length;
        const writeScore = writeWords.filter((w) => text.includes(w)).length;
        if (!text.trim()) {
            setDiscernMsg('Describe your goal in a sentence and Thoth will point you to the right path.');
            return;
        }
        if (codeScore > writeScore) {
            setDraft((d) => ({ ...d, type: 'App idea', premise: goal }));
            setTab('alchemist'); setView('studio');
            setDiscernMsg('Path discerned: Code / App. Create the project below, then open the Alchemist tab to turn it into a plan and scaffold.');
        } else {
            const type = text.includes('memoir')
                ? 'Memoir'
                : text.includes('course') || text.includes('teach')
                  ? 'Course'
                  : text.includes('spiritual') || text.includes('wisdom')
                    ? 'Spiritual book'
                    : 'Novel';
            setDraft((d) => ({ ...d, type, premise: goal }));
            setTab('manuscript'); setView('studio');
            setDiscernMsg(`Path discerned: Writing (${type}). Create the project below, then generate an outline in the Manuscript tab.`);
        }
    }

    function createProject(e) {
        e.preventDefault();
        const p = blankProject(draft);
        setProjects((prev) => [p, ...prev]);
        setActiveId(p.id);
        setDraft({ title: '', type: draft.type, premise: '', style: '', arc: '' });
        setNotice(`Created “${p.title}”. It autosaves in this browser as you work.`);
        setError('');
    }

    function deleteProject(id) {
        setProjects((prev) => {
            const next = prev.filter((p) => p.id !== id);
            if (activeId === id) setActiveId(next[0]?.id || null);
            return next;
        });
    }

    async function apiGenerate(mode, proj, extra = {}) {
        const res = await fetch('/api/generate', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', ...ownerHeaders() },
            body: JSON.stringify({
                mode,
                title: proj?.title || 'Untitled',
                type: proj?.type || 'Novel',
                premise: proj?.premise || '',
                style: proj?.style || '',
                arc: proj?.arc || '',
                codex: (proj?.codex || []).slice(0, 60).map((e) => ({ name: e.name, category: e.category, details: (e.details || '').slice(0, 500) })),
                seeker: registered ? { name: registered.name, plan: registered.plan } : undefined,
                agentId: activeAgent?.id || '',
                projectSummary: proj ? `outline ${proj.outline ? 'written' : 'not yet'}; chapters ${proj.chapters?.filter((c) => c.content).length || 0}/${proj.chapters?.length || 0} drafted${proj.chapters?.length ? ` (${proj.chapters.slice(0, 6).map((c) => c.title).join('; ')})` : ''}; Codex ${proj.codex?.length || 0} entries; plans ${(proj.plans || []).length}` : '',
                ...extra
            })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || `Generation failed (${res.status}).`);
        return data;
    }

    async function generate(mode, extra = {}, returnMeta = false) {
        if (!project) return null;
        setBusy(mode);
        setError('');
        setNotice('');
        try {
            const data = await apiGenerate(mode, project, extra);
            setNotice(
                data.warning ||
                    (data.source === 'openai' || data.source === 'workers-ai'
                        ? 'Generated with live AI. Review and edit before you rely on it.'
                        : 'Demo generation (no live brain) — built from your premise, style, and Codex.')
            );
            return returnMeta ? data : data.text;
        } catch (err) {
            setError(err.message || 'Generation failed. Check your connection and try again.');
            return null;
        } finally {
            setBusy('');
        }
    }

    async function generateOutline() {
        const text = await generate('outline');
        if (text) updateProject({ outline: text });
    }

    async function generateChapter(chapter) {
        const previous = project.chapters
            .filter((c) => c.id !== chapter.id)
            .map((c) => `${c.title}: ${c.summary}`)
            .join('\n');
        const text = await generate('chapter', { summary: chapter.summary || chapter.title, previous });
        if (text) {
            updateProject({
                chapters: project.chapters.map((c) => (c.id === chapter.id ? { ...c, content: text } : c))
            });
        }
    }

    async function generateAlchemist() {
        const a = project.alchemist;
        const text = await generate('alchemist', { idea: a.idea, style: a.style || project.style, context: a.context });
        if (text) updateProject({ alchemist: { ...a, output: text } });
    }

    // ONE shared AudioContext, created/resumed synchronously inside a
    // user gesture. iOS Safari starts contexts 'suspended' and a
    // context created after an await (e.g. after the TTS fetch) may
    // never run — the old code built a fresh context per reply and
    // never resumed it, so on Jay's phone Thoth could be silent with
    // the speaking state stuck. Unlocking once, in-gesture, fixes it.
    function unlockAudio() {
        try {
            const AC = window.AudioContext || window.webkitAudioContext;
            if (!AC) return null;
            if (!audioCtxRef.current) audioCtxRef.current = new AC();
            const ctx = audioCtxRef.current;
            if (ctx.state === 'suspended') ctx.resume().catch(() => {});
            // Silent blip inside the gesture: marks audio as allowed.
            const src = ctx.createBufferSource();
            src.buffer = ctx.createBuffer(1, 1, ctx.sampleRate);
            src.connect(ctx.destination);
            src.start(0);
            setVoiceUnlocked(true);
            if (!speechPrimedRef.current && window.speechSynthesis) {
                speechPrimedRef.current = true;
                try { const prime = new SpeechSynthesisUtterance(' '); prime.volume = 0; window.speechSynthesis.speak(prime); } catch { /* ignore */ }
            }
            return ctx;
        } catch { return null; }
    }

    // Feed the talking avatar from a WebAudio node: RMS level -> mouthRef.
    // Returns a stop function. Never throws into the voice path.
    function feedAvatarAnalyser(ctx, node) {
        try {
            const analyser = ctx.createAnalyser();
            analyser.fftSize = 512;
            analyser.smoothingTimeConstant = 0.55;
            node.connect(analyser);
            const buf = new Uint8Array(analyser.fftSize);
            let raf = 0;
            const tick = () => {
                analyser.getByteTimeDomainData(buf);
                mouthRef.current = { level: rmsLevel(buf), at: performance.now() };
                raf = requestAnimationFrame(tick);
            };
            tick();
            return () => { cancelAnimationFrame(raf); mouthRef.current = { level: 0, at: 0 }; };
        } catch { return () => {}; }
    }

    // Route a plain <audio> element through an analyser for the avatar.
    // Same-origin/blob audio only; on any failure the avatar's syllable
    // fallback carries the beak instead.
    function feedAvatarFromAudioElement(audio) {
        try {
            const ctx = unlockAudio();
            if (!ctx) return () => {};
            const srcNode = ctx.createMediaElementSource(audio);
            srcNode.connect(ctx.destination);
            const stop = feedAvatarAnalyser(ctx, srcNode);
            // Shared context stays open for the next reply; only this
            // element's node is disconnected.
            return () => { stop(); try { srcNode.disconnect(); } catch { /* done */ } };
        } catch { return () => {}; }
    }

    function playAudioElement(audio, stopAvatar = () => {}) {
        return new Promise((resolve, reject) => {
            let settled = false;
            const finish = (fn, value) => {
                if (settled) return;
                settled = true;
                clearTimeout(timer);
                stopAvatar();
                try { URL.revokeObjectURL(audio.src); } catch { /* ignore */ }
                fn(value);
            };
            const timer = setTimeout(() => finish(resolve), 45000);
            audio.volume = 1;
            audio.playsInline = true;
            audio.preload = 'auto';
            audio.onended = () => finish(resolve);
            audio.onerror = () => finish(reject, new Error('audio element failed'));
            audioRef.current = { pause: () => { try { audio.pause(); } catch { /* done */ } finish(resolve); } };
            const started = audio.play();
            if (started?.catch) started.catch((error) => finish(reject, error));
        });
    }

    async function browserSpeak(cleanText, generation = speechGenerationRef.current) {
        if (!window.speechSynthesis) return false;
        const chunks = chunkForSpeech(cleanText, BROWSER_CHUNK_CHARS);
        if (!chunks.length) return false;
        // iOS/Chrome may report no voices on first call; wait briefly.
        let voices = window.speechSynthesis.getVoices().filter((v) => v.lang?.startsWith('en'));
        if (!voices.length) {
            await new Promise((resolve) => {
                const done = () => resolve();
                window.speechSynthesis.addEventListener?.('voiceschanged', done, { once: true });
                setTimeout(done, 700);
            });
            voices = window.speechSynthesis.getVoices().filter((v) => v.lang?.startsWith('en'));
        }
        // Reuse the exact opening browser voice all session; only pick
        // (same deep-voice preference as before) when none is locked yet.
        let deep = browserVoiceRef.current
            ? voices.find((v) => v.voiceURI === browserVoiceRef.current.voiceURI && v.name === browserVoiceRef.current.name)
            : null;
        if (!deep) {
            deep = voices.find((v) => /male|david|daniel|george|arthur|brian|fred|alex/i.test(v.name)) || voices[0] || null;
            if (deep) browserVoiceRef.current = deep;
        }
        for (const chunk of chunks) {
            if (generation !== speechGenerationRef.current) return false;
            await new Promise((resolve) => {
                const utter = new SpeechSynthesisUtterance(chunk);
                utteranceRef.current = utter; // prevent GC dropping callbacks
                utter.volume = THOTH_VOICE_PROFILE.volume;
                utter.rate = THOTH_VOICE_PROFILE.rate;
                utter.pitch = THOTH_VOICE_PROFILE.pitch;
                utter.lang = deep?.lang || 'en-US';
                if (deep) utter.voice = deep;
                utter.onboundary = () => { mouthRef.current = { level: 0.16 + Math.random() * 0.14, at: performance.now() }; };
                let settled = false;
                const finish = () => {
                    if (settled) return;
                    settled = true;
                    clearInterval(resumeTimer);
                    clearTimeout(timer);
                    mouthRef.current = { level: 0, at: 0 };
                    resolve();
                };
                utter.onend = finish;
                utter.onerror = finish;
                // Chrome can pause long utterances; short chunks + resume
                // keep the outcome audible to the last sentence.
                const resumeTimer = setInterval(() => { try { window.speechSynthesis.resume(); } catch { /* ignore */ } }, 5000);
                const timer = setTimeout(finish, Math.min(30000, 3000 + chunk.length * 110));
                try { window.speechSynthesis.resume?.(); window.speechSynthesis.speak(utter); }
                catch { finish(); }
            });
        }
        return generation === speechGenerationRef.current;
    }

    async function playServerChunk(blob, generation) {
        try {
            const ctx = unlockAudio();
            if (!ctx) throw new Error('no audio context');
            if (ctx.state === 'suspended') {
                await Promise.race([ctx.resume(), new Promise((r) => setTimeout(r, 800))]);
                if (ctx.state === 'suspended') throw new Error('audio locked until first tap');
            }
            const buf = await ctx.decodeAudioData(await blob.arrayBuffer());
            if (!buf.duration || buf.duration < 0.15) throw new Error('empty decoded audio');
            let peak = 0; let sum = 0; let count = 0;
            for (let ch = 0; ch < buf.numberOfChannels; ch++) {
                const data = buf.getChannelData(ch);
                const step = Math.max(1, Math.floor(data.length / 12000));
                for (let i = 0; i < data.length; i += step) {
                    const v = Math.abs(data[i]);
                    if (v > peak) peak = v;
                    sum += data[i] * data[i]; count++;
                }
            }
            const rms = count ? Math.sqrt(sum / count) : 0;
            if (peak < 0.003) throw new Error('silent server audio');
            const src = ctx.createBufferSource(); src.buffer = buf; src.playbackRate.value = THOTH_VOICE_PROFILE.rate; // opening rate, every reply
            const bass = ctx.createBiquadFilter(); bass.type = 'lowshelf'; bass.frequency.value = 110; bass.gain.value = 1.6;
            const presence = ctx.createBiquadFilter(); presence.type = 'peaking'; presence.frequency.value = 3000; presence.Q.value = 1.0; presence.gain.value = 2.4;
            const top = ctx.createBiquadFilter(); top.type = 'highshelf'; top.frequency.value = 7500; top.gain.value = -0.7;
            const comp = ctx.createDynamicsCompressor();
            comp.threshold.value = -16; comp.knee.value = 18; comp.ratio.value = 4; comp.attack.value = 0.004; comp.release.value = 0.16;
            const master = ctx.createGain(); master.gain.value = normalizationGain(peak, rms);
            const dry = ctx.createGain(); dry.gain.value = 1;
            const wet = ctx.createGain(); wet.gain.value = 0.045;
            const verb = ctx.createConvolver();
            const irLen = Math.floor(ctx.sampleRate * 0.8);
            const ir = ctx.createBuffer(2, irLen, ctx.sampleRate);
            for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); for (let i = 0; i < irLen; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / irLen, 2.8); }
            verb.buffer = ir;
            src.connect(bass); bass.connect(presence); presence.connect(top); top.connect(comp); comp.connect(master);
            master.connect(dry); dry.connect(ctx.destination);
            master.connect(verb); verb.connect(wet); wet.connect(ctx.destination);
            const stopAvatar = feedAvatarAnalyser(ctx, master);
            await new Promise((resolve) => {
                let settled = false;
                const finish = () => { if (!settled) { settled = true; stopAvatar(); resolve(); } };
                audioRef.current = { pause: () => { try { src.stop(); } catch { /* done */ } finish(); } };
                src.onended = finish;
                setTimeout(finish, (buf.duration / THOTH_VOICE_PROFILE.rate) * 1000 + 2500);
                src.start();
            });
            return generation === speechGenerationRef.current;
        } catch {
            if (generation !== speechGenerationRef.current) return false;
            const audio = new Audio(URL.createObjectURL(blob));
            audio.volume = 1;
            const stopAvatar = feedAvatarFromAudioElement(audio);
            await playAudioElement(audio, stopAvatar);
            return generation === speechGenerationRef.current;
        }
    }

    async function speakAloud(text, force = false) {
        if ((!voiceOnRef.current && !force) || typeof window === 'undefined') return;
        const cleanText = cleanForSpeech(text);
        if (!cleanText) return;
        const generation = ++speechGenerationRef.current;
        try { window.speechSynthesis?.cancel(); } catch { /* ignore */ }
        try { audioRef.current?.pause(); } catch { /* ignore */ }
        setSpeaking(true);
        try {
            const chunks = chunkForSpeech(cleanText);
            // Opening used browser fallback: stay on that same voice.
            if (voiceSourceRef.current === 'browser') {
                await browserSpeak(cleanText, generation);
                return;
            }
            for (let i = 0; i < chunks.length; i++) {
                if (generation !== speechGenerationRef.current) return;
                try {
                    const res = await fetch('/api/voice', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json', ...ownerHeaders() },
                        body: JSON.stringify({ text: chunks[i] }),
                        signal: AbortSignal.timeout(15000)
                    });
                    if (!res.ok) throw new Error('server voice unavailable');
                    const blob = await res.blob();
                    if (blob.size < 800) throw new Error('empty audio');
                    await playServerChunk(blob, generation);
                    voiceSourceRef.current = 'server';
                } catch {
                    // Aura quota/provider failure must not silence Thoth:
                    // speak this and every remaining chunk in browser voice.
                    voiceSourceRef.current = 'browser';
                    await browserSpeak(chunks.slice(i).join(' '), generation);
                    break;
                }
            }
        } finally {
            if (generation === speechGenerationRef.current) {
                mouthRef.current = { level: 0, at: 0 };
                setSpeaking(false);
            }
        }
    }

    function greetingText() {
        // Jay 2026-12-20: open with hello + how are you + introduce
        // himself. Use the name only if he actually knows it (signed in
        // or told); never tell anyone to register so he can know it.
        return openingGreeting({ name: account?.name || registered?.name || '' });
    }

    // Opening greeting, spoken live so the words are always the warm
    // hello/introduction above. (The old pre-rendered clone clip said
    // "Welcome home, Jay…" to every visitor, so it no longer opens the
    // app.) Auto mode first checks the audio context: if the phone
    // blocks autoplay, report blocked and let the first tap anywhere
    // unlock and greet — no button hunt, and no voice quota spent on a
    // greeting nobody could hear.
    async function playOpeningGreeting(auto = false, force = false) {
        if (greetingBusyRef.current || (greetedRef.current && !force)) return false;
        greetingBusyRef.current = true;
        setGreetingState('speaking');
        try {
            const ctx = unlockAudio();
            if (ctx && ctx.state === 'suspended') {
                await Promise.race([ctx.resume().catch(() => {}), new Promise((r) => setTimeout(r, 800))]);
                if (ctx.state === 'suspended') { setGreetingState('blocked'); return false; }
            }
            await speakAloud(greetingText(), true);
            greetedRef.current = true;
            setGreetingState('done');
            return true;
        } catch {
            setGreetingState('blocked');
            return false;
        } finally {
            greetingBusyRef.current = false;
            setSpeaking(false);
        }
    }

    function hearThothVoice() {
        unlockAudio();
        setVoiceOn(true); voiceOnRef.current = true;
        try { localStorage.setItem(VOICE_KEY, 'on'); } catch { /* ignore */ }
        playOpeningGreeting(false, true);
    }

    // Automatic greeting: try on load (allowed in installed/engaged
    // contexts); if the browser blocks it, the first tap/keypress
    // ANYWHERE unlocks audio and Thoth greets immediately. Taps on
    // Talk/Converse/voice-toggle run their own flow instead.
    useEffect(() => {
        if (!loaded) return undefined;
        const decision = greetingDecision({ loaded, voiceOn: voiceOnRef.current, alreadyGreeted: greetedRef.current, view: 'chat' });
        let timer = 0;
        if (decision.greet) {
            timer = setTimeout(() => { playOpeningGreeting(true); }, 700);
        }
        const unlock = (event) => {
            unlockAudio();
            if (greetedRef.current || !voiceOnRef.current) return;
            if (tapStartsOwnVoice(event.target)) { greetedRef.current = true; setGreetingState('done'); return; }
            playOpeningGreeting(true);
        };
        window.addEventListener('pointerdown', unlock, true);
        window.addEventListener('touchend', unlock, true);
        window.addEventListener('keydown', unlock, true);
        return () => {
            clearTimeout(timer);
            window.removeEventListener('pointerdown', unlock, true);
            window.removeEventListener('touchend', unlock, true);
            window.removeEventListener('keydown', unlock, true);
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [loaded]);

    function openSignup(planKey = 'seeker') {
        setSignup((prev) => ({ ...prev, plan: planKey }));
        setSignupDone(null);
        setSignupErrors({});
        setView('signup');
        setSidebarOpen(false);
    }

    async function submitSignup(e) {
        e.preventDefault();
        const errors = {};
        if (!signup.name.trim()) errors.name = 'Please tell Thoth your name.';
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(signup.email.trim())) errors.email = 'That email does not look complete.';
        const digits = signup.phone.replace(/\D/g, '');
        if (digits.length < 7 || digits.length > 15) errors.phone = 'Add a phone number with area code (7–15 digits).';
        if (!signup.consent) errors.consent = 'Please tick the box so we may send Thoth updates.';
        setSignupErrors(errors);
        if (Object.keys(errors).length) return;
        setBusy('signup'); setError('');
        try {
            const res = await fetch('/api/signup', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ ...signup, email: signup.email.trim(), website: '' })
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok || !data.stored) {
                if (data.fields) setSignupErrors(data.fields);
                throw new Error(data.error || 'Registration could not be saved just now. Please try again.');
            }
            const record = { name: signup.name.trim(), email: signup.email.trim().toLowerCase(), plan: signup.plan, goal: data.goal || signup.goal.trim(), department: data.department || 'front-office', receivedAt: data.receivedAt || null, at: Date.now() };
            try { localStorage.setItem(SIGNUP_KEY, JSON.stringify(record)); } catch { /* ignore */ }
            setRegistered(record);
            setSignupDone(record);
        } catch (err) {
            setError(err.message || 'Registration could not be saved just now.');
        } finally { setBusy(''); }
    }

    function openSpeak() {
        setView('chat');
        setSidebarOpen(false);
        setTimeout(() => document.getElementById('chat-input')?.focus({ preventScroll: true }), 300);
    }

    function chooseChamber(key) {
        // Switching chambers starts a fresh conversation in that chamber
        // (the old one stays in Recent conversations), so starter chips
        // show and replies never look like they came from the wrong chamber.
        if (key !== chamber) { activeChatIdRef.current = null; setActiveChatId(null); }
        setChamber(key);
        setView('chat');
        setSidebarOpen(false);
    }

    function talkAgent(agent) {
        setActiveAgent(agent);
        unlockAudio();
        speakAloud(agent.greeting, true);
    }
    function applyAgentRouting(agent) {
        // Specialty routing in the hand: Herald/Judge turn Search on,
        // task specialists turn Agent on, creation/writing keep search
        // off so the work stays in the chamber (Jay 2026-12-20).
        setSearchOn(agent.route.search === 'always');
        setAgentOn(agent.route.agent === 'always');
    }
    function workWithAgent(agent, starter) {
        setActiveAgent(agent);
        applyAgentRouting(agent);
        chooseChamber(agent.chamber);
        setChatInput(starter || agent.starter);
        setTimeout(() => document.getElementById('chat-input')?.focus({ preventScroll: true }), 300);
    }

    function openTool(toolTab) {
        if (toolTab === 'mission') { setView('mission'); setSidebarOpen(false); return; }
        if (toolTab === 'agent-tasks') { setView('agent-tasks'); setSidebarOpen(false); return; }
        if (toolTab === 'organize') { setView('organize'); setSidebarOpen(false); return; }
        if (toolTab === 'vault') { setView('vault'); setSidebarOpen(false); return; }
        if (toolTab === 'office') { setView('office'); setSidebarOpen(false); return; }
        if (toolTab === 'council') { setView('council'); setSidebarOpen(false); return; }
        if (toolTab === 'front') { setActiveAgent(null); setAgentOn(false); setSearchOn(false); newConversation(); setSidebarOpen(false); return; }
        if (['meet', 'pricing', 'signup'].includes(toolTab)) { setView(toolTab); setSidebarOpen(false); return; }
        setTab(toolTab);
        setView('studio');
        setSidebarOpen(false);
    }

    // --- Day organizer (Stage 1: paste/import your own email) ------------
    // Privacy: pasted text is sent once to build the plan and is not
    // stored server-side beyond the request. No passwords, ever. Stage 2
    // (connect your own Gmail with permission) comes later via OAuth.
    async function organizeDay(textArg) {
        const text = (textArg ?? dayText).trim();
        if (text.length < 20) { setError('Paste a little more of your emails or calendar notes — or tap “Try the sample inbox”.'); return null; }
        setBusy('organize'); setError(''); setDaySaved(false);
        try {
            const data = await apiGenerate('organize_day', project || blankProject(), { dayText: text });
            const plan = sanitizeDayPlan(data.dayPlan);
            if (!plan) throw new Error('Thoth could not build a plan from that text. Try pasting the emails with their subjects.');
            setDayPlan(plan);
            if (data.warning) setNotice(data.warning);
            // Save as task plan + Codex note on the active project.
            const title = `📅 Day plan — ${new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}`;
            const steps = [
                ...plan.priorities.map((x) => `⭐ ${x}`),
                ...plan.schedule.map((x) => `🕐 ${x.time ? `${x.time} — ` : ''}${x.item}`),
                ...plan.repliesOwed.map((x) => `✉️ Reply to ${x.who || 'sender'}: ${x.about}`),
                ...plan.deadlines.map((x) => `⏰ ${x.when ? `${x.when} — ` : ''}${x.what}`),
                ...plan.actions.map((x) => `✅ ${x}`)
            ].slice(0, 20);
            const base = project || blankProject();
            commitProject({
                ...base,
                plans: [{ id: uid(), title, steps, createdAt: Date.now() }, ...(base.plans || [])],
                codex: [...base.codex, { id: uid(), name: title, category: 'Note', details: formatDayPlan(plan) }],
                updatedAt: Date.now()
            });
            setDaySaved(true);
            return plan;
        } catch (err) {
            setError(err.message || 'The day organizer could not finish. Check your connection and try again.');
            return null;
        } finally { setBusy(''); }
    }

    function importDayFile(e) {
        const file = e.target.files?.[0];
        if (!file) return;
        file.text().then((text) => {
            let out = text;
            if (/\.ics$/i.test(file.name) || isIcsText(text)) {
                // Real .ics read (lib/ics.js): next 7 days, seeker's own
                // time zone, recurring events expanded, readable times.
                const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
                out = icsToDayNotes(text, { timeZone: zone })
                    || 'No events found in that calendar file for the next 7 days. Paste your calendar notes instead, or export a wider date range.';
            }
            setDayText((prev) => (prev ? `${prev}\n\n${out}` : out).slice(0, 12000));
            setNotice(`Imported ${file.name} — review it below, then tap Organize my day.`);
        }).catch(() => setError('That file could not be read. Paste the text instead.'));
        e.target.value = '';
    }


    // --- Agent mode: Thoth does the work, not just talks -----------------
    // The server returns an allowlisted JSON plan; execution happens here
    // against the seeker's own project state. No delete, no external
    // actions (email/post/pay) in v1 — promo is draft-and-save only.
    function commitProject(working) {
        setProjects((prev) => (prev.some((x) => x.id === working.id)
            ? prev.map((x) => (x.id === working.id ? working : x))
            : [working, ...prev]));
        setActiveId(working.id);
    }

    async function executeAgentActions(plan) {
        let working = project
            ? { ...project, chapters: [...project.chapters], codex: [...project.codex], plans: [...(project.plans || [])], alchemist: { ...project.alchemist } }
            : blankProject();
        const results = [];
        let pendingView = null;
        const labels = {
            create_project: 'Creating project', generate_outline: 'Generating outline', add_chapter: 'Adding chapter',
            generate_chapter: 'Writing chapter', add_codex: 'Adding to Codex', save_note: 'Saving note',
            create_task_plan: 'Building task plan', summarize_project: 'Summarising project',
            build_alchemist_plan: 'Building Alchemist plan', draft_promo: 'Drafting promo copy',
            export_manuscript: 'Exporting manuscript', open_tool: 'Opening tool', switch_chamber: 'Switching chamber', organize_day: 'Organizing your day'
        };
        for (let i = 0; i < plan.actions.length; i++) {
            const action = sanitizeAction(plan.actions[i]);
            if (!action) {
                results.push({ type: 'unknown', label: 'Skipped an action Thoth is not allowed to take', detail: 'Only in-app actions are permitted; nothing was deleted or sent anywhere.', ok: false });
                continue;
            }
            setAgentStatus(`🤖 Thoth is working… step ${i + 1}/${plan.actions.length}: ${labels[action.type] || action.type}`);
            try {
                const a = action.args;
                let label = labels[action.type];
                let detail = '';
                if (action.type === 'create_project') {
                    working = blankProject(a);
                    commitProject(working);
                    label = `Created project “${working.title}”`;
                    detail = `${working.type} · now your active project`;
                } else if (action.type === 'generate_outline') {
                    const data = await apiGenerate('outline', working);
                    working = { ...working, outline: data.text, updatedAt: Date.now() };
                    commitProject(working);
                    label = `Generated outline for “${working.title}”`;
                    detail = `${wordCount(data.text)} words · in the Manuscript studio`;
                } else if (action.type === 'add_chapter') {
                    working = { ...working, chapters: [...working.chapters, { id: uid(), title: a.title, summary: a.summary, content: '' }], updatedAt: Date.now() };
                    commitProject(working);
                    label = `Added chapter “${a.title}”`;
                } else if (action.type === 'generate_chapter') {
                    let chapter = working.chapters.find((c) => a.chapterTitle && c.title.toLowerCase().includes(a.chapterTitle.toLowerCase()))
                        || working.chapters.find((c) => !c.content)
                        || null;
                    if (!chapter) {
                        chapter = { id: uid(), title: a.chapterTitle || `Chapter ${working.chapters.length + 1}`, summary: a.summary, content: '' };
                        working = { ...working, chapters: [...working.chapters, chapter] };
                    }
                    const previous = working.chapters.filter((c) => c.id !== chapter.id).map((c) => `${c.title}: ${c.summary}`).join('\n');
                    const data = await apiGenerate('chapter', working, { summary: a.summary || chapter.summary || chapter.title, previous });
                    working = { ...working, chapters: working.chapters.map((c) => (c.id === chapter.id ? { ...c, content: data.text } : c)), updatedAt: Date.now() };
                    commitProject(working);
                    label = `Wrote “${chapter.title}”`;
                    detail = `${wordCount(data.text)} words drafted · in the Manuscript studio`;
                } else if (action.type === 'add_codex') {
                    const fresh = a.entries.filter((e) => !working.codex.some((x) => x.name.toLowerCase() === e.name.toLowerCase()));
                    working = { ...working, codex: [...working.codex, ...fresh.map((e) => ({ id: uid(), ...e }))], updatedAt: Date.now() };
                    commitProject(working);
                    label = `Added ${fresh.length} Codex ${fresh.length === 1 ? 'entry' : 'entries'}`;
                    detail = fresh.map((e) => e.name).join(', ') || 'Already in the Codex';
                } else if (action.type === 'save_note') {
                    working = { ...working, codex: [...working.codex, { id: uid(), name: a.title, category: 'Note', details: a.details }], updatedAt: Date.now() };
                    commitProject(working);
                    label = `Saved note “${a.title}” to the Codex`;
                } else if (action.type === 'create_task_plan') {
                    const entry = { id: uid(), title: a.title, steps: a.steps, createdAt: Date.now() };
                    working = {
                        ...working,
                        plans: [entry, ...(working.plans || [])],
                        codex: [...working.codex, { id: uid(), name: a.title, category: 'Note', details: a.steps.map((step, n) => `${n + 1}. ${step}`).join('\n') }],
                        updatedAt: Date.now()
                    };
                    commitProject(working);
                    label = `Created plan “${a.title}”`;
                    detail = a.steps.map((step, n) => `${n + 1}. ${step}`).join('\n');
                } else if (action.type === 'summarize_project') {
                    const drafted = working.chapters.filter((c) => c.content).length;
                    const words = wordCount(working.outline) + working.chapters.reduce((sum, c) => sum + wordCount(c.content), 0);
                    label = `Summarised “${working.title}”`;
                    detail = `${working.type} · premise: ${working.premise || '(none yet)'} · outline: ${working.outline ? 'yes' : 'not yet'} · chapters drafted: ${drafted}/${working.chapters.length} · Codex entries: ${working.codex.length} · plans: ${(working.plans || []).length} · ~${words} words so far. Next step: ${!working.outline ? 'generate the outline' : drafted < working.chapters.length ? 'draft the next chapter' : 'export or promote the work'}.`;
                } else if (action.type === 'build_alchemist_plan') {
                    const idea = a.idea || working.premise || working.title;
                    const data = await apiGenerate('alchemist', working, { idea, style: a.style || working.style, context: a.context });
                    working = { ...working, alchemist: { idea, style: a.style, context: a.context, output: data.text }, updatedAt: Date.now() };
                    commitProject(working);
                    label = 'Built the Alchemist plan';
                    detail = `${wordCount(data.text)} words · MVP, stack, scaffold and first tasks in the Alchemist panel`;
                } else if (action.type === 'draft_promo') {
                    let text = a.text;
                    if (!text) {
                        const data = await apiGenerate('speak', working, {
                            chamber: 'herald', history: [],
                            message: `Draft a short ${a.platform || 'social'} launch post about ${a.topic || working.title}. One hook, two vivid lines, one call to action. Return only the post text.`
                        });
                        text = data.text;
                    }
                    working = { ...working, codex: [...working.codex, { id: uid(), name: `Promo draft: ${a.topic || working.title}`, category: 'Note', details: text }], updatedAt: Date.now() };
                    commitProject(working);
                    label = 'Drafted promo copy and saved it to the Codex';
                    detail = `${text.slice(0, 220)}${text.length > 220 ? '…' : ''} (draft only — nothing posted)`;
                } else if (action.type === 'export_manuscript') {
                    exportMarkdown(working);
                    label = `Exported “${working.title}” as Markdown`;
                    detail = 'Check your downloads';
                } else if (action.type === 'organize_day') {
                    if (a.text && a.text.length >= 20) {
                        const data = await apiGenerate('organize_day', working, { dayText: a.text });
                        const plan = sanitizeDayPlan(data.dayPlan);
                        if (!plan) throw new Error('Could not build a day plan from the pasted text.');
                        setDayPlan(plan); setDaySaved(true);
                        const title = `📅 Day plan — ${new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}`;
                        working = {
                            ...working,
                            plans: [{ id: uid(), title, steps: plan.actions.slice(0, 20), createdAt: Date.now() }, ...(working.plans || [])],
                            codex: [...working.codex, { id: uid(), name: title, category: 'Note', details: formatDayPlan(plan) }],
                            updatedAt: Date.now()
                        };
                        commitProject(working);
                        pendingView = 'organize';
                        label = 'Organized your day';
                        detail = formatDayPlan(plan).slice(0, 600);
                    } else {
                        pendingView = 'organize';
                        label = 'Opened the day organizer';
                        detail = 'Paste your emails or calendar notes — or try the sample inbox — and Thoth will build your plan.';
                    }
                } else if (action.type === 'open_tool') {
                    pendingView = a.tool;
                    label = `Opened ${a.tool}`;
                } else if (action.type === 'switch_chamber') {
                    setChamber(a.chamber);
                    pendingView = 'chat';
                    label = `Switched to the ${CHAMBERS.find((c) => c.key === a.chamber)?.name || a.chamber} chamber`;
                }
                results.push({ type: action.type, label, detail, ok: true });
            } catch (err) {
                results.push({ type: action.type, label: `${labels[action.type] || action.type} failed`, detail: err.message || 'Something went wrong.', ok: false });
            }
        }
        if (pendingView) {
            if (['manuscript', 'codex', 'alchemist'].includes(pendingView)) { setTab(pendingView); setView('studio'); }
            else setView(pendingView);
        }
        return results;
    }

    async function runAgent(message, history, agentOverride) {
        setBusy('agent');
        setAgentStatus('🤖 Thoth is planning…');
        setError('');
        let plan = null;
        let toolTrace = [];
        let toolSources = [];
        try {
            const data = await apiGenerate('agent', project || blankProject(), {
                message, history, chamber: agentOverride?.chamber || chamber, agentId: agentOverride?.id || activeAgent?.id || '',
                agentContext: {
                    chapters: (project?.chapters || []).map((c) => c.title),
                    codexNames: (project?.codex || []).map((e) => e.name),
                    hasOutline: !!project?.outline
                }
            });
            plan = sanitizePlan(data.plan);
            toolTrace = Array.isArray(data.toolTrace) ? data.toolTrace.slice(0, 8) : [];
            toolSources = Array.isArray(data.sources) ? data.sources : [];
            if (data.warning) setNotice(data.warning);
        } catch {
            plan = null;
        }
        if (!plan) plan = demoAgentPlan(message, { title: project?.title });
        if (!plan) {
            const reply = 'I could not turn that into a task I can do inside the app yet. I can plan your day and money, draft messages, search current facts, create projects and plans, write, and export — tell me the job plainly and I will do it.';
            setChat((prev) => [...prev, { role: 'thoth', text: reply, actions: [] }]);
            setBusy(''); setAgentStatus('');
            speakAloud(reply, false);
            return;
        }
        const results = await executeAgentActions(plan);
        setChat((prev) => [...prev, { role: 'thoth', text: plan.reply, actions: results, toolTrace, sources: toolSources }]);
        setBusy(''); setAgentStatus('');
        speakAloud(plan.reply, false);
    }

    // Streaming chat: words appear as Thoth thinks them. Creation light
    // plays only until the first words land. Falls back to plain JSON
    // generation if streaming is unavailable for any reason.
    async function streamSpeak(message, history, agentOverride) {
        setBusy('speak'); setError(''); setStreamingText('');
        const proj = project || blankProject();
        try {
            const res = await fetch('/api/generate', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', ...ownerHeaders() },
                body: JSON.stringify({
                    mode: 'speak', stream: true, message, history, chamber: agentOverride?.chamber || chamber, agentId: agentOverride?.id || activeAgent?.id || '', search: searchOn || routeForAgent(agentOverride?.id || activeAgent?.id, message)?.search === true,
                    title: proj.title, type: proj.type, premise: proj.premise, style: proj.style, arc: proj.arc,
                    codex: (proj.codex || []).slice(0, 60).map((e) => ({ name: e.name, category: e.category, details: (e.details || '').slice(0, 500) })),
                    seeker: registered ? { name: registered.name, plan: registered.plan } : undefined,
                    projectSummary: `outline ${proj.outline ? 'written' : 'not yet'}; chapters ${proj.chapters?.filter((c) => c.content).length || 0}/${proj.chapters?.length || 0} drafted; Codex ${proj.codex?.length || 0} entries`
                })
            });
            if (!res.ok || !res.body || !(res.headers.get('content-type') || '').includes('text/event-stream')) {
                throw new Error('stream unavailable');
            }
            const reader = res.body.getReader();
            const decoder = new TextDecoder();
            let buffer = '';
            let full = '';
            let done = null;
            for (;;) {
                const { done: eof, value } = await reader.read();
                if (eof) break;
                buffer += decoder.decode(value, { stream: true });
                const frames = buffer.split('\n\n');
                buffer = frames.pop() || '';
                for (const frame of frames) {
                    for (const line of frame.split('\n')) {
                        if (!line.startsWith('data:')) continue;
                        try {
                            const evt = JSON.parse(line.slice(5).trim());
                            if (evt.type === 'delta' && evt.text) { full += evt.text; setStreamingText(full); }
                            if (evt.type === 'done') done = evt;
                            if (evt.type === 'error') throw new Error(evt.error);
                        } catch (err) { if (err.message && !err.message.includes('JSON')) throw err; }
                    }
                }
            }
            if (done?.text) return done;
            if (done?.corrected && done?.text) return { text: done.text, sources: done?.sources || [] };
            if (full.trim()) return { text: full.trim(), sources: done?.sources || [] };
            throw new Error('empty stream');
        } catch {
            setStreamingText(null);
            return generate('speak', { message, history, chamber: agentOverride?.chamber || chamber, agentId: agentOverride?.id || activeAgent?.id || '', search: searchOn || routeForAgent(agentOverride?.id || activeAgent?.id, message)?.search === true }, true);
        } finally {
            setStreamingText(null);
            setBusy('');
        }
    }

    async function sendChat(e, preset) {
        e?.preventDefault();
        const message = (preset || chatInput).trim();
        if (!message || busy) return;
        const history = chat.slice(-60).map((m) => ({ role: m.role, text: (m.text || '').slice(0, 1200) }));
        if (!ownerAccess) setUsage((prev) => {
            const today = new Date().toISOString().slice(0, 10);
            const next = prev.date === today ? { date: today, count: prev.count + 1 } : { date: today, count: 1 };
            try { localStorage.setItem(USAGE_KEY, JSON.stringify(next)); } catch { /* ignore */ }
            return next;
        });
        setChat((prev) => [...prev, { role: 'seeker', text: message }]);
        setChatInput('');
        const jsRun = message.match(/^run js:\s*([\s\S]+)$/i);
        if (jsRun) {
            try {
                // Isolated blob Worker (lib/js-sandbox.js): no DOM, no
                // localStorage/session token, no network entry points.
                const { logs, result } = await runJsSandboxed(jsRun[1]);
                const out = [...logs, ...(result !== null && result !== undefined ? [`=> ${result}`] : [])].join('\n') || '(ran with no output)';
                const reply = `⚡ Ran in a sandboxed worker (no access to your account or storage):\n\`\`\`\n${out}\n\`\`\``;
                setChat((prev) => [...prev, { role: 'thoth', text: reply }]);
                return reply;
            } catch (err) {
                const reply = `⚡ JavaScript error: ${err.message}`;
                setChat((prev) => [...prev, { role: 'thoth', text: reply }]);
                return reply;
            }
        }
        // Council Leader routing: a mission given to the Leader is
        // classified to its specialist (creation/writing/search/…)
        // and that agent takes over the chat, chamber and toggles.
        let routedAgent = activeAgent;
        if (activeAgent?.id === 'council-leader') {
            routedAgent = classifySpecialty(message);
            if (routedAgent.id !== activeAgent.id) {
                setActiveAgent(routedAgent);
                setChamber(routedAgent.chamber);
                applyAgentRouting(routedAgent);
                setNotice(`👑 Council Leader assigned ${routedAgent.name} — ${routedAgent.specialty}.`);
            }
        }
        // Inventor renders for real: a render ask typed in chat goes
        // straight to the studio (FLUX photo / 3-frame video), not to
        // a text pack. Pack/storyboard asks still go to the brain.
        const renderAsk = message.match(/\b(render|make|create|generate|draw|paint)\b[^.]{0,40}\b(photo|picture|image|video|reel|poster|cover)\b/i)
            && !/\b(prompt|storyboard|script|pack|shot list)\b/i.test(message);
        if (renderAsk && (routedAgent?.id === 'inventor' || chamber === 'inventor' || !routedAgent)) {
            const inventor = routedAgent?.id === 'inventor' ? routedAgent : classifySpecialty('create a video scene');
            setActiveAgent(inventor);
            setChamber('inventor');
            applyAgentRouting(inventor);
            const scene = message.replace(/^\s*(please\s+)?(render|make|create|generate|draw|paint)\s+(me\s+)?(a\s+|an\s+)?(photo|picture|image|video|reel|poster|cover)(\s+of|\s+for|:)?\s*/i, '').trim() || message;
            setInventorPrompt(scene);
            setNotice('🎬 The Inventor is rendering — watch the studio panel below the chat.');
            setTimeout(() => window.dispatchEvent(new CustomEvent('thoth-inventor-render', {
                detail: { scene, count: /\b(video|reel)\b/i.test(message) ? 3 : 1 }
            })), 350);
            return '';
        }
        const specialtyRoute = routeForAgent(routedAgent?.id, message);
        // Agent On must not swallow plain current-fact questions
        // ("2026 World Cup winner?"): those go to speak, where search
        // auto-triggers with sources — no toggle hunt (Jay, 2026-12-19).
        // Search specialists (Herald/Judge) likewise answer in speak
        // with live cited search unless the task needs tools/actions.
        const wantsAgent = detectAgentIntent(message)
            || (agentOn && !needsWebSearch(message) && !specialtyRoute?.search);
        if (wantsAgent) {
            await runAgent(message, history, routedAgent);
            return '';
        }
        const data = await streamSpeak(message, history, routedAgent);
        if (data?.warning) setNotice(data.warning);
        const reply = data?.text || 'The chamber is quiet for a moment — check your connection and speak again.';
        setChat((prev) => [...prev, { role: 'thoth', text: reply, sources: data?.sources || [] }]);
        await speakAloud(reply, false);
        return reply;
    }

    // Continuous voice conversation: listen -> transcribe -> Thoth replies
    // aloud (living avatar moves) -> listen again, until switched off.
    // Two hearing paths: SpeechRecognition where the browser has it,
    // otherwise record a clip and let the server transcribe it
    // (/api/transcribe, Workers AI Whisper) — iOS Safari / webviews.
    function currentVoicePath() {
        return voiceInputPath({
            hasRecognition: typeof window !== 'undefined' && Boolean(window.SpeechRecognition || window.webkitSpeechRecognition),
            hasMediaRecorder: typeof window !== 'undefined' && typeof window.MediaRecorder !== 'undefined',
            hasGetUserMedia: typeof navigator !== 'undefined' && Boolean(navigator.mediaDevices?.getUserMedia)
        });
    }

    // Resolves { text, error } — error is a mic error code, never a
    // silent '' the caller loops on forever.
    function listenOnceRecognition() {
        return new Promise((resolve) => {
            const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
            const rec = new Recognition();
            recRef.current = rec;
            rec.lang = 'en-US';
            rec.interimResults = true;
            rec.maxAlternatives = 1;
            setListening(true);
            let done = false;
            let heard = '';
            const finish = (text, error = '') => {
                if (done) return;
                done = true;
                clearTimeout(cap);
                setListening(false);
                resolve({ text: (text || '').trim(), error });
            };
            const cap = setTimeout(() => { try { rec.stop(); } catch { /* ignore */ } finish(heard, heard ? '' : 'no-speech'); }, 15000);
            rec.onresult = (event) => {
                for (const result of event.results) {
                    if (result[0]?.transcript) heard = result[0].transcript;
                    if (result.isFinal) finish(heard);
                }
            };
            rec.onerror = (event) => finish(heard, heard ? '' : (event.error || 'unknown'));
            rec.onend = () => finish(heard, heard ? '' : 'no-speech');
            try { rec.start(); } catch { finish('', 'aborted'); }
        });
    }

    async function listenOnceRecord() {
        let stream;
        try {
            stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        } catch (err) {
            const code = err?.name === 'NotAllowedError' ? 'not-allowed' : err?.name === 'NotFoundError' ? 'audio-capture' : 'unknown';
            return { text: '', error: code };
        }
        setListening(true);
        try {
            const mime = pickRecorderMime((m) => window.MediaRecorder.isTypeSupported(m));
            const recorder = new window.MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
            recRef.current = recorder;
            const chunks = [];
            recorder.ondataavailable = (e) => { if (e.data?.size) chunks.push(e.data); };
            const stopped = new Promise((resolve) => { recorder.onstop = resolve; });
            // Voice-activity stop: end the clip after a breath of silence.
            const ctx = unlockAudio();
            let raf = 0;
            let vadOk = false;
            try {
            if (ctx) {
                const srcNode = ctx.createMediaStreamSource(stream);
                const analyser = ctx.createAnalyser();
                analyser.fftSize = 512;
                srcNode.connect(analyser);
                const buf = new Uint8Array(analyser.fftSize);
                const startedAt = performance.now();
                let lastLoudAt = startedAt;
                let heardSpeech = false;
                const tick = () => {
                    analyser.getByteTimeDomainData(buf);
                    const now = performance.now();
                    if (rmsLevel(buf) >= SPEECH_RMS_THRESHOLD) { heardSpeech = true; lastLoudAt = now; }
                    if (recorder.state === 'recording' && shouldStopRecording({ startedAt, lastLoudAt, heardSpeech, now })) {
                        try { recorder.stop(); } catch { /* done */ }
                        return;
                    }
                    if (recorder.state === 'recording') raf = requestAnimationFrame(tick);
                };
                tick();
                vadOk = true;
            }
            } catch { vadOk = false; }
            if (!vadOk) {
                setTimeout(() => { try { recorder.stop(); } catch { /* done */ } }, 6000);
            }
            recorder.start();
            await stopped;
            cancelAnimationFrame(raf);
            const blob = new Blob(chunks, { type: recorder.mimeType || mime || 'audio/mp4' });
            if (!blob.size) return { text: '', error: 'no-speech' };
            setVoiceNotice('𓂀 Thoth is making out your words…');
            const form = new FormData();
            form.append('audio', blob, `voice.${(blob.type.includes('webm') ? 'webm' : blob.type.includes('ogg') ? 'ogg' : 'm4a')}`);
            const res = await fetch('/api/transcribe', { method: 'POST', body: form });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) return { text: '', error: 'unsupported', message: data.error || '' };
            return data.text ? { text: data.text, error: '' } : { text: '', error: 'no-speech' };
        } catch {
            return { text: '', error: 'unknown' };
        } finally {
            setListening(false);
            stream.getTracks().forEach((t) => t.stop());
        }
    }

    function listenOnce() {
        const path = currentVoicePath();
        if (path === 'recognition') return listenOnceRecognition();
        if (path === 'record') return listenOnceRecord();
        return Promise.resolve({ text: '', error: 'unsupported' });
    }

    async function toggleConverse() {
        unlockAudio(); // synchronous, inside the tap — iOS requirement
        if (converseRef.current) {
            converseRef.current = false;
            setConverseOn(false);
            try { recRef.current?.stop(); } catch { /* ignore */ }
            window.speechSynthesis?.cancel();
            audioRef.current?.pause();
            setSpeaking(false); setListening(false);
            setVoiceNotice('');
            return;
        }
        if (currentVoicePath() === 'none') {
            setVoiceNotice(micErrorMessage('unsupported'));
            return;
        }
        converseRef.current = true;
        setConverseOn(true);
        setVoiceOn(true); voiceOnRef.current = true;
        setVoiceNotice('');
        greetedRef.current = true;
        setVoiceNotice('🗣 Thoth is greeting you — then speak.');
        await Promise.race([
            speakAloud('I am Thoth. I am listening — speak to me.', true),
            new Promise((r) => setTimeout(r, 12000))
        ]);
        if (converseRef.current) setVoiceNotice('🎙 Thoth is listening — speak now.');
        let silentRounds = 0;
        while (converseRef.current) {
            const { text: heard, error, message } = await listenOnce();
            if (!converseRef.current) break;
            if (error && isFatalMicError(error)) {
                setVoiceNotice(message || micErrorMessage(error));
                break;
            }
            if (!heard.trim()) {
                silentRounds += 1;
                if (silentRounds >= 3) { setVoiceNotice(micErrorMessage('no-speech')); break; }
                await new Promise((r) => setTimeout(r, 500));
                continue;
            }
            silentRounds = 0;
            setVoiceNotice('');
            await sendChat(null, heard.trim());
        }
        converseRef.current = false;
        setConverseOn(false);
        setListening(false);
    }

    async function listen() {
        unlockAudio();
        if (currentVoicePath() === 'none') { setVoiceNotice(micErrorMessage('unsupported')); return; }
        setVoiceNotice('');
        const { text, error, message } = await listenOnce();
        if (text) { setChatInput(text); setVoiceNotice('Heard you — tap Ask, or edit first.'); }
        else if (error && error !== 'aborted') setVoiceNotice(message || micErrorMessage(error));
    }

    function exportMarkdown(projArg) {
        const project = (projArg && projArg.title ? projArg : null) || projects.find((p) => p.id === activeId) || projects[0] || null;
        if (!project) return;
        const lines = [
            `# ${project.title}`,
            '',
            `- Type: ${project.type}`,
            `- Premise: ${project.premise}`,
            `- Style: ${project.style}`,
            `- Narrative arc: ${project.arc}`,
            '',
            '## Codex',
            ...project.codex.map((e) => `- **${e.name}** (${e.category}): ${e.details}`),
            '',
            '## Outline',
            project.outline || '_(none yet)_',
            '',
            '## Chapters',
            ...project.chapters.flatMap((c) => [`### ${c.title}`, '', `_${c.summary}_`, '', c.content || '_(not drafted yet)_', '']),
            '## Project Alchemist',
            project.alchemist?.output || '_(none yet)_',
            ''
        ];
        const blob = new Blob([lines.join('\n')], { type: 'text/markdown' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${project.title.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'thoth-project'}.md`;
        a.click();
        URL.revokeObjectURL(url);
    }

    const visibleCodex = project
        ? project.codex.filter((e) =>
              `${e.name} ${e.category} ${e.details}`.toLowerCase().includes(codexSearch.toLowerCase())
          )
        : [];

    const activeChamber = CHAMBERS.find((c) => c.key === chamber) || CHAMBERS[0];

    // --- Creation light: cinematic working state -------------------------
    function creationContext() {
        let kind = 'thinking';
        if (busy === 'agent') kind = 'agent';
        else if (busy === 'organize' || (busy === 'speak' && searchOn)) kind = 'search';
        else if (busy === 'outline' || busy === 'chapter' || chamber === 'scribe' || chamber === 'codex') kind = 'writing';
        else if (busy === 'alchemist' || chamber === 'alchemist' || chamber === 'herald') kind = 'building';
        const pool = CREATION_POOLS[kind];
        const video = pool[creationSpinRef.current % pool.length];
        const status = busy === 'agent' && agentStatus ? agentStatus : '';
        return { kind, video, status };
    }
    const creationBusy = ['speak', 'agent', 'outline', 'chapter', 'alchemist', 'organize'].includes(busy);
    useEffect(() => {
        if (creationBusy) {
            creationSpinRef.current += 1; // rotate footage between tasks
            setSettlingCtx(null);
        } else if (lastCreationCtxRef.current) {
            // Light settles as the answer reveals; answer is never delayed.
            setSettlingCtx(lastCreationCtxRef.current);
            lastCreationCtxRef.current = null;
            const t = setTimeout(() => setSettlingCtx(null), 550);
            return () => clearTimeout(t);
        }
        return undefined;
    }, [creationBusy]);
    const liveCreationCtx = creationBusy ? creationContext() : null;
    const cleanStage = view === 'chat' && chat.length === 0;
    if (liveCreationCtx) lastCreationCtxRef.current = liveCreationCtx;

    return (
        <div id="top" className="flex h-dvh w-full overflow-hidden bg-[radial-gradient(ellipse_at_top,#2a2113_0%,#07080d_55%)]">
            {sidebarOpen && <button type="button" aria-label="Close menu" className={`fixed inset-0 z-30 bg-black/60 ${cleanStage ? '' : 'lg:hidden'}`} onClick={() => setSidebarOpen(false)} />}
            <aside className={`fixed inset-y-0 left-0 z-40 flex w-[300px] max-w-[85vw] flex-col overflow-y-auto border-r border-white/10 bg-[#0c0d13] p-4 transition-transform ${cleanStage ? '' : 'lg:static lg:z-auto lg:w-[300px] lg:shrink-0 lg:translate-x-0'} ${sidebarOpen ? 'translate-x-0' : '-translate-x-full'}`} aria-label="Thoth chambers and projects">
                <div className="flex items-center gap-3 px-1 py-2">
                    <ThothMark size={52} className="shrink-0 shadow-[0_0_18px_rgba(231,196,118,0.35)]" />
                    <div>
                        <p className="font-display text-2xl leading-none text-amber-100">Thoth</p>
                        <p className="text-[11px] uppercase tracking-[0.2em] text-teal-200/80">Wisdom · Memory · Creation</p>
                    </div>
                    <button type="button" className="btn btn-ghost ml-auto !min-h-[44px] !px-3 lg:hidden" aria-label="Close menu" onClick={() => setSidebarOpen(false)}>✕</button>
                </div>
                <button type="button" className="btn btn-gold mt-3 w-full" onClick={newConversation}>＋ New conversation</button>
                {registered ? (
                    <p className="mt-3 rounded-2xl border border-teal-300/40 bg-teal-300/10 px-3 py-2.5 text-xs leading-snug text-teal-100">𓂀 Registered: <strong className="capitalize">{registered.plan}</strong>{registered.plan === 'seeker' ? ' — welcome, Seeker' : ' waitlist — checkout coming soon'}</p>
                ) : (
                    <button type="button" className="btn mt-3 w-full border border-amber-300/60 bg-amber-300/10 text-amber-100" onClick={() => openSignup('seeker')}>𓂀 Join Thoth — sign up free</button>
                )}
                <button type="button" data-no-auto-greet className="btn btn-ghost mt-2 w-full" onClick={hearThothVoice}>🔊 Hear Thoth&apos;s voice</button>
                <button type="button" className="btn btn-ghost mt-2 w-full" aria-pressed={creationLightOn} onClick={() => { const next = !creationLightOn; setCreationLightOn(next); try { localStorage.setItem(CREATION_LIGHT_KEY, next ? 'on' : 'off'); } catch { /* ignore */ } }}>✨ Creation light: {creationLightOn ? 'On' : 'Off'}</button>
                <div className="mt-3 flex items-center gap-3 rounded-2xl border border-amber-300/30 bg-amber-300/[0.07] px-3 py-2.5">
{ownerAccess ? (<>
                    <span className="rounded-full border border-amber-300/70 bg-amber-300/25 px-2.5 py-1 text-[11px] font-bold uppercase tracking-wider text-amber-50">👑 Owner</span>
                    <span className="min-w-0 text-xs leading-snug text-stone-200">Unlimited — no subscription, no daily counter. You built this house, Jay.</span>
                    </>) : (<>
                    <span className="rounded-full border border-amber-300/50 bg-amber-300/15 px-2.5 py-1 text-[11px] font-bold uppercase tracking-wider text-amber-100">Free plan</span>
                    <span className="min-w-0 text-xs leading-snug text-stone-300">Seeker · {Math.min(usage.count, FREE_DAILY_LIMIT)}/{FREE_DAILY_LIMIT} messages today</span>
                    <button type="button" className="ml-auto shrink-0 text-sm font-semibold text-[#e7c476] underline cursor-pointer" onClick={() => { setView('pricing'); setSidebarOpen(false); }}>Upgrade</button>
                    </>)}
                </div>
                <div className="mt-3 rounded-2xl border border-white/10 bg-white/[0.04] px-3 py-3">
                    <p className="text-xs font-bold uppercase tracking-wider text-amber-100">☁️ Your account &amp; cloud memory</p>
                    {account ? (
                        <>
                            <p className="mt-1.5 break-all text-xs leading-snug text-stone-300">Signed in as <strong className="text-stone-50">{account.email}</strong> · <span className="capitalize">{ownerAccess ? 'owner · unlimited' : account.plan}</span> plan. Your projects, Codex, and conversations follow you to any device.</p>
                            {cloudChoice && (
                                <div className="mt-2 flex flex-col gap-2">
                                    <button type="button" className="btn btn-gold w-full" onClick={() => pendingVaultRef.current && adoptVault(pendingVaultRef.current)}>Load cloud copy here</button>
                                    <button type="button" className="btn btn-ghost w-full" onClick={() => cloudSaveNow()}>Keep this device — replace cloud</button>
                                </div>
                            )}
                            <div className="mt-2 flex gap-2">
                                <button type="button" className="btn btn-ghost flex-1" onClick={() => cloudSaveNow()}>Save now</button>
                                <button type="button" className="btn btn-ghost flex-1" onClick={signOut}>Sign out</button>
                            </div>
                        </>
                    ) : (
                        <>
                            <p className="mt-1.5 text-xs leading-snug text-stone-400">Create an account so Thoth remembers your projects and conversations on every device — free, no card.</p>
                            <div className="mt-2 flex flex-col gap-2">
                                <input className="field w-full" autoComplete="name" placeholder="Your name (new accounts)" aria-label="Your name" value={authForm.name} onChange={(e) => setAuthForm({ ...authForm, name: e.target.value })} />
                                <input className="field w-full" type="email" autoComplete="email" placeholder="you@example.com" aria-label="Email" value={authForm.email} onChange={(e) => setAuthForm({ ...authForm, email: e.target.value })} />
                                <input className="field w-full" type="password" autoComplete="current-password" placeholder="Password (8+ characters)" aria-label="Password" value={authForm.password} onChange={(e) => setAuthForm({ ...authForm, password: e.target.value })} />
                                <input className="field w-full" placeholder="Your goal — what should Thoth help you achieve? (new accounts)" aria-label="Your goal" maxLength={500} value={authForm.goal} onChange={(e) => setAuthForm({ ...authForm, goal: e.target.value })} />
                            </div>
                            <div className="mt-2 flex gap-2">
                                <button type="button" className="btn btn-gold flex-1" disabled={authBusy} onClick={() => signInOrRegister('register')}>Create account</button>
                                <button type="button" className="btn btn-ghost flex-1" disabled={authBusy} onClick={() => signInOrRegister('login')}>Sign in</button>
                            </div>
                            <p className="mt-2 text-[11px] leading-snug text-stone-500">Keep your password safe — email password reset is not wired yet. Thoth never sees or stores your password itself.</p>
                        </>
                    )}
                    {cloudStatus && <p className="mt-2 text-xs leading-snug text-teal-100" role="status">{cloudStatus}</p>}
                </div>
                <p className="label mt-6">Chambers — what Thoth does</p>
                <nav className="flex flex-col gap-1" aria-label="Chambers">
                    {CHAMBERS.map((c) => (
                        <button key={c.key} type="button" onClick={() => chooseChamber(c.key)} aria-pressed={view === 'chat' && chamber === c.key}
                            className={`flex min-h-[52px] items-center gap-3 rounded-xl px-3 py-2 text-left cursor-pointer focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-amber-300/70 ${view === 'chat' && chamber === c.key ? 'border border-amber-300/60 bg-amber-300/10' : 'border border-transparent hover:bg-white/5'}`}>
                            <span aria-hidden="true" className="text-xl">{c.icon}</span>
                            <span>
                                <span className="block font-semibold text-stone-50">{c.name}</span>
                                <span className="block text-xs text-stone-400">{c.desc}</span>
                            </span>
                        </button>
                    ))}
                </nav>
                <p className="label mt-6">Tools</p>
                <nav className="flex flex-col gap-1" aria-label="Tools">
                    {[['manuscript', '✍️ Manuscript studio'], ['codex', '📜 Codex panel'], ['alchemist', '⚗️ Alchemist panel']].map(([key, label]) => (
                        <button key={key} type="button" onClick={() => openTool(key)} className="flex min-h-[48px] items-center rounded-xl px-3 py-2 text-left text-stone-100 cursor-pointer hover:bg-white/5 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-amber-300/70">{label}</button>
                    ))}
                    <button type="button" onClick={() => openTool('mission')} aria-pressed={view === 'mission'} className={`flex min-h-[48px] items-center rounded-xl px-3 py-2 text-left cursor-pointer focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-amber-300/70 ${view === 'mission' ? 'border border-amber-300/60 bg-amber-300/10 text-amber-50' : 'border border-transparent text-stone-100 hover:bg-white/5'}`}>🚀 Mission Control — paste anything</button>
                    <button type="button" onClick={() => openTool('agent-tasks')} aria-pressed={view === 'agent-tasks'} className={`flex min-h-[48px] items-center rounded-xl px-3 py-2 text-left cursor-pointer focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-amber-300/70 ${view === 'agent-tasks' ? 'border border-amber-300/60 bg-amber-300/10 text-amber-50' : 'border border-transparent text-stone-100 hover:bg-white/5'}`}>🗂️ Middle office — Agent Tasks</button>
                    <button type="button" onClick={() => openTool('organize')} aria-pressed={view === 'organize'} className={`flex min-h-[48px] items-center rounded-xl px-3 py-2 text-left cursor-pointer focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-amber-300/70 ${view === 'organize' ? 'border border-amber-300/60 bg-amber-300/10 text-amber-50' : 'border border-transparent text-stone-100 hover:bg-white/5'}`}>🧭 Keeper — everyday life</button>
                    <button type="button" onClick={() => openTool('vault')} aria-pressed={view === 'vault'} className={`flex min-h-[48px] items-center rounded-xl px-3 py-2 text-left cursor-pointer focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-amber-300/70 ${view === 'vault' ? 'border border-amber-300/60 bg-amber-300/10 text-amber-50' : 'border border-transparent text-stone-100 hover:bg-white/5'}`}>📁 My Vault — my files</button>
                    <button type="button" onClick={() => openTool('front')} className="flex min-h-[48px] items-center rounded-xl px-3 py-2 text-left text-stone-100 cursor-pointer hover:bg-white/5 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-amber-300/70">🏢 Front office — plain Thoth</button>
                    <button type="button" onClick={() => openTool('office')} aria-pressed={view === 'office'} className={`flex min-h-[48px] items-center rounded-xl px-3 py-2 text-left cursor-pointer focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-amber-300/70 ${view === 'office' ? 'border border-amber-300/60 bg-amber-300/10 text-amber-50' : 'border border-transparent text-stone-100 hover:bg-white/5'}`}>🔐 Back office — owner data</button>
                    <button type="button" onClick={() => openTool('council')} aria-pressed={view === 'council'} className={`flex min-h-[48px] items-center rounded-xl px-3 py-2 text-left cursor-pointer focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-amber-300/70 ${view === 'council' ? 'border border-amber-300/60 bg-amber-300/10 text-amber-50' : 'border border-transparent text-stone-100 hover:bg-white/5'}`}>𓂀 Agent Council — 10 bots, 24/7</button>
                    <button type="button" onClick={() => { setView('meet'); setSidebarOpen(false); }} className="flex min-h-[48px] items-center rounded-xl px-3 py-2 text-left text-stone-100 cursor-pointer hover:bg-white/5 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-amber-300/70">🎬 Meet Thoth — videos</button>
                    <button type="button" onClick={() => { setView('pricing'); setSidebarOpen(false); }} aria-pressed={view === 'pricing'} className={`flex min-h-[48px] items-center rounded-xl px-3 py-2 text-left cursor-pointer focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-amber-300/70 ${view === 'pricing' ? 'border border-amber-300/60 bg-amber-300/10 text-amber-50' : 'border border-transparent text-stone-100 hover:bg-white/5'}`}>💎 Plans &amp; pricing</button>
                </nav>
                {conversations.length > 0 && (
                    <>
                        <p className="label mt-6">Recent conversations</p>
                        <ul className="flex flex-col gap-1">
                            {conversations.slice(0, 6).map((c) => (
                                <li key={c.id} className={`flex items-center gap-1 rounded-xl pr-1 ${activeChatId === c.id && view === 'chat' ? 'border border-amber-300/50 bg-amber-300/10' : 'border border-transparent hover:bg-white/5'}`}>
                                    <button type="button" onClick={() => openConversation(c)} className="min-h-[48px] min-w-0 flex-1 px-3 py-2 text-left cursor-pointer focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-amber-300/70 rounded-xl">
                                        <span className="block truncate text-sm font-medium text-stone-100">{c.title}</span>
                                        <span className="block text-[11px] uppercase tracking-wider text-stone-500">{CHAMBERS.find((x) => x.key === c.chamber)?.name || 'Speak with Thoth'}</span>
                                    </button>
                                    <button type="button" aria-label={`Rename conversation ${c.title}`} title="Rename" className="tap-link shrink-0 !px-2 text-stone-400" onClick={() => renameConversation(c)}>✎</button>
                                    <button type="button" aria-label={`Delete conversation ${c.title}`} title="Delete" className="tap-link shrink-0 !px-2 text-stone-400" onClick={() => deleteConversation(c)}>🗑</button>
                                </li>
                            ))}
                        </ul>
                    </>
                )}
                <p className="label mt-6">Projects</p>
                <ul className="flex flex-col gap-1">
                    {projects.map((p) => (
                        <li key={p.id}>
                            <button type="button" onClick={() => { setActiveId(p.id); setView('studio'); setSidebarOpen(false); }} aria-pressed={project?.id === p.id}
                                className={`flex min-h-[48px] w-full flex-col justify-center rounded-xl px-3 py-2 text-left cursor-pointer focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-amber-300/70 ${project?.id === p.id ? 'border border-teal-300/50 bg-teal-300/10' : 'border border-transparent hover:bg-white/5'}`}>
                                <span className="font-display text-lg leading-tight text-stone-50">{p.title}</span>
                                <span className="text-[11px] uppercase tracking-wider text-teal-200/80">{p.type}</span>
                            </button>
                        </li>
                    ))}
                </ul>
                <p className="mt-auto pt-6 text-xs text-stone-500">Projects autosave in this browser and sync to your account when signed in. Thoth live brain is on.</p>
            </aside>
            <main className="flex min-w-0 flex-1 flex-col">
                {!cleanStage && (<header className="flex items-center gap-2 border-b border-white/10 px-3 py-2 sm:px-5">
                    <button type="button" className="btn btn-ghost shrink-0 !px-3 !py-2 text-sm lg:hidden" aria-label="Open menu — chambers and projects" onClick={() => setSidebarOpen(true)}>☰<span className="sr-only">Menu</span></button>
                    <p className="min-w-0 truncate font-display text-lg text-amber-100 sm:text-xl">{view === 'chat' ? `${activeChamber.icon} ${activeChamber.name}` : view === 'council' ? '𓂀 Agent Council — 24/7' : view === 'meet' ? '🎬 Meet Thoth' : view === 'pricing' ? '💎 Plans & pricing' : view === 'signup' ? '𓂀 Join Thoth' : view === 'mission' ? '🚀 Mission Control' : view === 'agent-tasks' ? '🗂️ Agent Tasks — draft & approve' : view === 'organize' ? '🧭 Keeper — everyday life' : view === 'vault' ? '📁 My Vault' : view === 'office' ? '🔐 Back office' : '✍️ Studio'}</p>
                    <button type="button" data-no-auto-greet className="btn btn-ghost ml-auto shrink-0 !px-3 !py-2 text-sm" onClick={() => { unlockAudio(); const next = !voiceOn; setVoiceOn(next); voiceOnRef.current = next; try { localStorage.setItem(VOICE_KEY, next ? 'on' : 'off'); } catch { /* ignore */ } if (!next) { speechGenerationRef.current++; window.speechSynthesis?.cancel(); audioRef.current?.pause(); mouthRef.current = { level: 0, at: 0 }; setSpeaking(false); } else if (!greetedRef.current) playOpeningGreeting(); }} aria-pressed={voiceOn} aria-label={voiceOn ? 'Thoth voice on — tap to mute' : 'Thoth voice off — tap to hear him'}>
                        {voiceOn ? "🔊" : "🔇"}<span className="hidden sm:inline"> Voice: {voiceOn ? "On" : "Off"}</span>
                    </button>
                    <button type="button" data-no-auto-greet className={`btn shrink-0 !px-3 !py-2 text-sm ${converseOn ? "btn-gold" : "btn-ghost"}`} onClick={toggleConverse} aria-pressed={converseOn}>{converseOn ? (listening ? "🎙 Listening… tap to stop" : speaking ? "🗣 Speaking… tap to stop" : "⏹ End") : "🗣 Talk"}</button>
                </header>)}
                    {!['organize','signup','studio'].includes(view) && (notice || error) && (<div className="border-b border-amber-300/30 bg-black px-4 py-2" role="status" aria-live="polite"><div className="mx-auto w-full max-w-5xl">{notice && <p className="text-sm text-teal-200">{notice}</p>}{error && <p className="text-sm text-red-300">{error}</p>}</div></div>)}
                    {view === 'chat' && (
                        <>
                            <div className={cleanStage ? "relative flex-1 overflow-hidden bg-black" : "flex-1 overflow-y-auto px-4 py-6 sm:px-8"} aria-live="polite">
                                <div className={cleanStage ? "flex h-full w-full flex-col" : "mx-auto flex w-full max-w-3xl flex-col gap-4"}>
                                    {chat.length === 0 && (
                                        <section className="thoth-clean-stage" aria-label="Thoth — ask him anything">
                                            <TalkingAvatar speaking={speaking} listening={listening} mouthRef={mouthRef} variant="plain" />
                                            <button type="button" className="thoth-clean-menu" aria-label="Open menu — chambers and projects" onClick={() => setSidebarOpen(true)}>☰</button>
                                            <div className="thoth-clean-overlay">
                                                <h1>{OPENING_HEADLINE}</h1>
                                                <p className="thoth-clean-intro">{OPENING_INTRO}</p>
                                                <p className="thoth-clean-status" role="status" aria-live="polite">{voiceNotice || (listening ? '🎙 Thoth is listening — speak now.' : speaking ? '🗣 Thoth is speaking…' : greetingState === 'blocked' ? '👆 Tap anywhere and Thoth will greet you out loud.' : 'Ask me anything — type below, or tap Talk.')}</p>
                                            </div>
                                        </section>
                                    )}
                                    {chat.length > 0 && (speaking || converseOn) && (
                                        <div className="flex items-center gap-3 rounded-2xl border border-amber-300/30 bg-black/40 p-2">
                                            {activeAgent ? <div className="agent-live"><AgentFigure agent={activeAgent} speaking={speaking} mouthRef={mouthRef} /></div> : <TalkingAvatar speaking={speaking} listening={listening} mouthRef={mouthRef} variant="plain-bar" />}
                                            <p className="text-sm text-amber-100">{listening ? `🎙 ${activeAgent?.name || 'Thoth'} is listening…` : speaking ? `🗣 ${activeAgent?.name || 'Thoth'} is speaking…` : `𓂀 ${activeAgent?.name || 'Thoth'} is with you — speak when ready.`}</p>
                                        </div>
                                    )}
                                    {voiceNotice && chat.length > 0 && <p className="rounded-2xl border border-amber-300/40 bg-amber-300/10 px-4 py-3 text-sm text-amber-100" role="status">{voiceNotice}</p>}
                                    {chat.map((m, i) => (
                                        <div key={i} className={`flex gap-3 ${m.role === 'thoth' ? '' : 'flex-row-reverse'}`}>
                                            {m.role === 'thoth' && <ThothMark size={36} className="mt-1 shrink-0" />}
                                            <div className={`max-w-[85%] whitespace-pre-wrap rounded-2xl px-4 py-3 text-[15px] leading-relaxed ${m.role === 'thoth' ? 'border border-amber-300/25 bg-white/[0.04] text-amber-50' : 'bg-teal-300/15 text-teal-50'}`}>
                                                <span className="mb-1 block text-[11px] uppercase tracking-wider opacity-70">{m.role === 'thoth' ? '𓂀 Thoth' : 'You'}</span>
                                                {m.text.replace(/\n\nSources:[\s\S]*$/, '')}
                                                {m.sources?.length > 0 && (
                                                    <span className="mt-3 block border-t border-white/10 pt-2 text-xs">
                                                        <span className="mb-1 block uppercase tracking-wider opacity-70">Sources</span>
                                                        {m.sources.map((src, si) => (
                                                            <a key={si} href={src.url} target="_blank" rel="noreferrer" className="mb-1 block text-teal-200 underline">[{si + 1}] {src.title}</a>
                                                        ))}
                                                    </span>
                                                )}
                                                {m.toolTrace?.length > 0 && (
                                                    <span className="mt-3 block rounded-xl border border-amber-300/30 bg-amber-300/[0.06] px-3 py-2.5">
                                                        <span className="mb-1.5 block text-[11px] font-bold uppercase tracking-wider text-amber-200">🔧 Tool steps</span>
                                                        {m.toolTrace.map((t, ti) => (
                                                            <span key={ti} className="mb-1.5 block text-sm">
                                                                <span>{t.ok ? '✅' : '⚠️'} {t.tool}</span>
                                                                {t.summary && <span className="mt-0.5 block whitespace-pre-wrap text-xs text-stone-300">{t.summary}</span>}
                                                            </span>
                                                        ))}
                                                    </span>
                                                )}
                                                {m.actions?.length > 0 && (
                                                    <span className="mt-3 block rounded-xl border border-teal-300/30 bg-teal-300/[0.07] px-3 py-2.5">
                                                        <span className="mb-1.5 block text-[11px] font-bold uppercase tracking-wider text-teal-200">🤖 Actions taken</span>
                                                        {m.actions.map((act, ai) => (
                                                            <span key={ai} className="mb-1.5 block text-sm">
                                                                <span>{act.ok ? '✅' : '⚠️'} {act.label}</span>
                                                                {act.detail && <span className="mt-0.5 block whitespace-pre-wrap text-xs text-stone-300">{act.detail}</span>}
                                                            </span>
                                                        ))}
                                                        <span className="mt-2 flex flex-wrap gap-2">
                                                            <button type="button" className="rounded-full border border-amber-300/50 px-3 py-1.5 text-xs font-semibold text-amber-100 cursor-pointer" onClick={() => openTool('manuscript')}>Open Manuscript</button>
                                                            <button type="button" className="rounded-full border border-amber-300/50 px-3 py-1.5 text-xs font-semibold text-amber-100 cursor-pointer" onClick={() => openTool('codex')}>Open Codex</button>
                                                            <button type="button" className="rounded-full border border-amber-300/50 px-3 py-1.5 text-xs font-semibold text-amber-100 cursor-pointer" onClick={() => openTool('alchemist')}>Open Alchemist</button>
                                                        </span>
                                                    </span>
                                                )}
                                                {m.role === 'thoth' && (
                                                    <button type="button" onClick={() => copyReply(m.text, i)} className="mt-2 block text-xs font-semibold text-amber-200/80 underline cursor-pointer" aria-label="Copy Thoth's reply">
                                                        {copiedIdx === i ? '✓ Copied' : '⧉ Copy reply'}
                                                    </button>
                                                )}
                                            </div>
                                        </div>
                                    ))}
                                    {streamingText ? (
                                        <div className="flex gap-3" aria-live="polite">
                                            <ThothMark size={36} className="mt-1 shrink-0" />
                                            <div className="max-w-[85%] whitespace-pre-wrap rounded-2xl border border-amber-300/25 bg-white/[0.04] px-4 py-3 text-[15px] leading-relaxed text-amber-50">
                                                <span className="mb-1 block text-[11px] uppercase tracking-wider opacity-70">𓂀 Thoth</span>
                                                {streamingText.replace(/\n\nSources:[\s\S]*$/, '')}<span className="streaming-caret" aria-hidden="true" />
                                            </div>
                                        </div>
                                    ) : null}
                                    {((busy === 'speak' && !streamingText) || busy === 'agent') && (creationLightOn && liveCreationCtx
                                        ? <CreationLight context={liveCreationCtx} />
                                        : busy === 'agent'
                                            ? <p className="flex items-center gap-3 pl-12 text-sm text-teal-200" role="status"><img src="/images/poster-thoth-agent.jpg" alt="" className="h-11 w-11 rounded-xl border border-teal-300/40 object-cover" />{agentStatus || '🤖 Thoth is working…'}</p>
                                            : <p className="pl-12 text-sm text-stone-400">{searchOn ? '🔎 Searching the web…' : 'Thoth is thinking…'}</p>)}
                                    {creationLightOn && settlingCtx && !(busy === 'speak' || busy === 'agent') && <CreationLight context={settlingCtx} settling />}
                                </div>
                            </div>
                            {activeAgent?.id === 'keeper' && (
                                <div className="border-t border-amber-300/25 bg-black px-4 py-4 sm:px-8">
                                    <div className="mx-auto w-full max-w-3xl">
                                        <KeeperStudio compact />
                                    </div>
                                </div>
                            )}
                            {(activeAgent?.id === 'inventor' || chamber === 'inventor') && (
                                <div className="border-t border-amber-300/25 bg-black px-4 py-4 sm:px-8">
                                    <div className="mx-auto w-full max-w-3xl">
                                        <InventorStudio prompt={inventorPrompt} setPrompt={setInventorPrompt} ownerHeaders={ownerHeaders} account={account}
                                            onRendered={(text) => { setChat((prev) => [...prev, { role: 'thoth', text }]); speakAloud(text, false); }} />
                                    </div>
                                </div>
                            )}
                            <div className="border-t border-white/10 bg-[#07080d]/95 px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3 sm:px-8">
                                {!cleanStage && activeAgent && (<p className="mx-auto mb-2 w-full max-w-3xl text-xs text-amber-200/90" role="status">𓂀 {activeAgent.name} · <strong>{activeAgent.specialty}</strong> · tools: {activeAgent.toolLabels.join(', ')}</p>)}
                                {!cleanStage && (<div className="mx-auto mb-2 flex w-full max-w-3xl flex-wrap gap-2">
                                    <button type="button" aria-pressed={agentOn} onClick={() => setAgentOn((v) => !v)} className={`min-h-[40px] rounded-full border px-3.5 py-1.5 text-sm font-semibold cursor-pointer focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-amber-300/70 ${agentOn ? 'border-amber-300/70 bg-amber-300/15 text-amber-100' : 'border-white/15 text-stone-300 hover:bg-white/5'}`}>🤖 Agent: {agentOn ? 'On — ask Thoth to DO something' : 'Off'}</button>
                                    <button type="button" aria-pressed={searchOn} onClick={() => setSearchOn((v) => !v)} className={`min-h-[40px] rounded-full border px-3.5 py-1.5 text-sm font-semibold cursor-pointer focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-amber-300/70 ${searchOn ? 'border-teal-300/70 bg-teal-300/15 text-teal-100' : 'border-white/15 text-stone-300 hover:bg-white/5'}`}>🔎 Search the web: {searchOn ? 'On' : 'Off'}</button>
                                </div>)}
                                <form className="mx-auto flex w-full max-w-3xl items-end gap-2" onSubmit={sendChat}>
                                    <label htmlFor="chat-input" className="sr-only">Ask Thoth</label>
                                    <input id="chat-input" className="field !min-h-[52px] min-w-0 grow !rounded-full !px-4" placeholder={cleanStage ? "Ask Thoth anything — day, money, messages, work, create…" : activeAgent ? `Give ${activeAgent.name} a task — ${activeAgent.specialty}…` : agentOn ? "Give Thoth a task…" : "Ask Thoth…"} autoFocus={cleanStage} value={chatInput} onChange={(e) => setChatInput(e.target.value)} />
                                    <button type="button" data-no-auto-greet className="btn btn-gold shrink-0 !min-h-[52px] !rounded-full !px-5 text-base font-bold" onClick={listen} disabled={listening} aria-label="Talk to Thoth with your voice">{listening ? '🎙 Listening…' : '🎙 Talk'}</button>
                                    <button type="submit" className="btn btn-gold shrink-0 !px-4" disabled={!!busy || !chatInput.trim()}>Ask</button>
                                </form>
                                {!cleanStage && (<p className="mx-auto mt-2 w-full max-w-3xl text-center text-xs text-stone-500">
                                    Tap the gold Talk button and speak, or type. Thoth answers out loud. · {ownerAccess ? '👑 Owner — unlimited' : `Free plan: ${Math.min(usage.count, FREE_DAILY_LIMIT)} of ${FREE_DAILY_LIMIT} messages today`}
                                    {!ownerAccess && usage.count >= FREE_DAILY_LIMIT ? <> — demo replies keep flowing for now; <button type="button" className="font-semibold text-[#e7c476] underline cursor-pointer" onClick={() => setView('pricing')}>see Scribe for unlimited</button></> : null}
                                </p>)}
                            </div>
                        </>
                    )}


                    {view === 'organize' && (
                        <div className="flex-1 overflow-y-auto px-4 py-6 sm:px-8">
                            <div className="mx-auto flex w-full max-w-3xl flex-col">
                                <h1 className="text-center !text-4xl text-amber-50">🧭 Keeper — organize my day</h1>
                                <p className="mt-3 text-center text-stone-300">Paste your emails or calendar notes and Thoth will build your day: <strong className="text-amber-100">priorities, timeline, replies you owe, deadlines, and action items</strong> — then save it as a plan you can follow.</p>
                                <p className="mt-3 rounded-2xl border border-teal-300/30 bg-teal-300/[0.07] px-4 py-3 text-sm leading-relaxed text-teal-100">🔒 <strong>Your email stays yours.</strong> Today you paste or import it yourself; the text is processed only to build your plan and is <strong>not stored on the server</strong> beyond that request. Thoth will <strong>never ask for your password</strong>. Connecting your own Gmail with your permission is coming soon — paste works right now, for any user.</p>
                                <label htmlFor="day-text" className="label mt-6">Your emails / calendar notes</label>
                                <textarea id="day-text" className="field w-full" rows={10} placeholder="Paste emails here (with From/Subject lines if you can), or today's calendar notes…" value={dayText} onChange={(e) => setDayText(e.target.value.slice(0, 12000))} />
                                <div className="mt-3 flex flex-wrap gap-2">
                                    <button type="button" className="btn btn-gold grow" disabled={busy === 'organize'} onClick={() => organizeDay()}>{busy === 'organize' ? 'Thoth is organizing…' : '📅 Organize my day'}</button>
                                    <button type="button" className="btn btn-ghost" onClick={() => { setDayText(SAMPLE_INBOX); setNotice('Sample inbox loaded — tap Organize my day to see Thoth work.'); }}>Try the sample inbox</button>
                                    <label className="btn btn-ghost cursor-pointer">Import .txt / .ics<input type="file" accept=".txt,.ics,text/plain,text/calendar" className="sr-only" onChange={importDayFile} /></label>
                                </div>
                                {creationLightOn && liveCreationCtx && busy === 'organize' && <div className="mt-5 [&>.creation-light]:ml-0 [&>.creation-light]:max-w-none"><CreationLight context={liveCreationCtx} /></div>}
                                {error && <p className="mt-4 rounded-xl border border-red-300/40 bg-red-300/10 px-4 py-3 text-sm text-red-100" role="alert">{error}</p>}
                                {notice && <p className="mt-4 rounded-xl border border-amber-300/30 bg-amber-300/10 px-4 py-3 text-sm text-amber-100" role="status">{notice}</p>}
                                {dayPlan && (
                                    <section className="card mt-6" aria-live="polite" aria-label="Your day plan">
                                        <h2 className="!text-3xl text-amber-50">Your day, organized</h2>
                                        {dayPlan.summary && <p className="mt-2 text-stone-200">{dayPlan.summary}</p>}
                                        {dayPlan.priorities.length > 0 && (<><h3 className="mt-5 text-amber-100">⭐ Top priorities</h3><ol className="mt-2 list-decimal space-y-1.5 pl-5 text-stone-200">{dayPlan.priorities.map((x, i) => <li key={i}>{x}</li>)}</ol></>)}
                                        {dayPlan.schedule.length > 0 && (<><h3 className="mt-5 text-amber-100">🕐 Today’s timeline</h3><ul className="mt-2 space-y-1.5 text-stone-200">{dayPlan.schedule.map((x, i) => <li key={i}><strong className="text-teal-200">{x.time || '—'}</strong> {x.item}</li>)}</ul></>)}
                                        {dayPlan.repliesOwed.length > 0 && (<><h3 className="mt-5 text-amber-100">✉️ Replies you owe</h3><ul className="mt-2 space-y-1.5 text-stone-200">{dayPlan.repliesOwed.map((x, i) => <li key={i}>{x.who && <strong className="text-stone-50">{x.who}: </strong>}{x.about}</li>)}</ul></>)}
                                        {dayPlan.deadlines.length > 0 && (<><h3 className="mt-5 text-amber-100">⏰ Deadlines</h3><ul className="mt-2 space-y-1.5 text-stone-200">{dayPlan.deadlines.map((x, i) => <li key={i}>{x.when && <strong className="text-red-300">{x.when} — </strong>}{x.what}</li>)}</ul></>)}
                                        {dayPlan.actions.length > 0 && (<><h3 className="mt-5 text-amber-100">✅ Action items</h3><ul className="mt-2 space-y-1.5 text-stone-200">{dayPlan.actions.map((x, i) => <li key={i}>☐ {x}</li>)}</ul></>)}
                                        {daySaved && <p className="mt-5 rounded-xl border border-teal-300/30 bg-teal-300/[0.07] px-3 py-2.5 text-sm text-teal-100">Saved as a task plan + Codex note on “{project?.title}”. Ask Thoth in chat to turn any item into a draft, a plan, or a next step — he handles tasks to completion.</p>}
                                    </section>
                                )}
                                <div className="mt-6"><KeeperStudio /></div>
                            </div>
                        </div>
                    )}
                    {view === 'vault' && (
                        <VaultPanel
                            account={account}
                            getToken={() => accountTokenRef.current}
                            onNeedSignIn={() => setSidebarOpen(true)}
                        />
                    )}
                    {view === 'office' && (
                        <OwnerOffice
                            account={account}
                            getToken={() => accountTokenRef.current}
                            onNeedSignIn={() => setSidebarOpen(true)}
                            ownerAccess={ownerAccess}
                            onOwnerKeyVerified={activateOwnerAccess}
                        />
                    )}
                    {view === 'signup' && (
                        <div className="flex-1 overflow-y-auto px-4 py-6 sm:px-8">
                            <div className="mx-auto flex w-full max-w-xl flex-col items-center">
                                <ThothMark size={96} className="shadow-[0_0_36px_rgba(231,196,118,0.35)]" />
                                <h1 className="mt-4 text-center !text-4xl text-amber-50">Join Thoth</h1>
                                <p className="mt-3 text-center text-stone-300">Register with your email and phone number. <strong className="text-amber-100">Seeker is free and immediate.</strong> Members will soon connect their own email (with permission) so Thoth can organize their day automatically — today, paste your emails into 📅 Organize my day and he does it now. Scribe and Polymath are pre-subscription: reserve your place now — checkout is coming soon, no card is taken and nothing is charged today.</p>
                                {signupDone ? (
                                    <section className="card mt-8 w-full border-teal-300/50 text-center" aria-live="polite">
                                        <p className="font-display text-2xl text-amber-50">𓂀 You&apos;re on the list, {signupDone.name.split(' ')[0]}.</p>
                                        <p className="mt-3 text-stone-200">Thoth will remember you as a <strong className="capitalize">{signupDone.plan}</strong>{signupDone.plan === 'seeker' ? ' — your free registration is complete.' : ' pre-subscriber. We will email and text you when checkout opens — nothing has been charged.'}</p>
                                        {signupDone.goal && <p className="mt-3 rounded-xl border border-amber-300/40 bg-amber-300/10 px-4 py-3 text-amber-100">🎯 Goal received by the Front office: {signupDone.goal}</p>}
                                        <button type="button" className="btn btn-gold mt-6 w-full" onClick={openSpeak}>Speak with Thoth</button>
                                    </section>
                                ) : (
                                    <form className="card mt-8 flex w-full flex-col gap-4" onSubmit={submitSignup} noValidate>
                                        <div>
                                            <label htmlFor="signup-name" className="label">Your name</label>
                                            <input id="signup-name" className="field w-full" autoComplete="name" placeholder="Your name" value={signup.name} onChange={(e) => setSignup({ ...signup, name: e.target.value })} />
                                            {signupErrors.name && <p className="mt-1 text-sm text-red-300">{signupErrors.name}</p>}
                                        </div>
                                        <div>
                                            <label htmlFor="signup-email" className="label">Email address</label>
                                            <input id="signup-email" type="email" className="field w-full" autoComplete="email" placeholder="you@example.com" value={signup.email} onChange={(e) => setSignup({ ...signup, email: e.target.value })} />
                                            {signupErrors.email && <p className="mt-1 text-sm text-red-300">{signupErrors.email}</p>}
                                        </div>
                                        <div>
                                            <label htmlFor="signup-phone" className="label">Phone number</label>
                                            <input id="signup-phone" type="tel" className="field w-full" autoComplete="tel" placeholder="(555) 555-5555" value={signup.phone} onChange={(e) => setSignup({ ...signup, phone: e.target.value })} />
                                            {signupErrors.phone && <p className="mt-1 text-sm text-red-300">{signupErrors.phone}</p>}
                                        </div>
                                        <fieldset>
                                            <legend className="label">Choose your path</legend>
                                            <div className="flex flex-col gap-2">
                                                {PLANS.map((plan) => (
                                                    <label key={plan.key} className={`flex min-h-[52px] cursor-pointer items-center gap-3 rounded-xl border px-3 py-2 ${signup.plan === plan.key ? 'border-amber-300/70 bg-amber-300/10' : 'border-white/10 hover:bg-white/5'}`}>
                                                        <input type="radio" name="plan" value={plan.key} checked={signup.plan === plan.key} onChange={() => setSignup({ ...signup, plan: plan.key })} className="h-5 w-5 accent-amber-300" />
                                                        <span className="flex-1"><strong className="text-stone-50">{plan.name}</strong> <span className="text-sm text-stone-400">— {plan.tagline}</span></span>
                                                        <span className="text-sm text-amber-100">{plan.monthly === 0 ? 'Free' : `$${plan.monthly}/mo later`}</span>
                                                    </label>
                                                ))}
                                            </div>
                                        </fieldset>
                                        <div><label htmlFor="signup-goal" className="label">Your goal — what should Thoth help you achieve?</label><textarea id="signup-goal" className="field w-full" rows={3} maxLength={500} placeholder="Example: organize my business, write my book, plan my week…" value={signup.goal} onChange={(e)=>setSignup({...signup,goal:e.target.value})} /></div>
                                        <label className="flex cursor-pointer items-start gap-3 text-sm text-stone-300">
                                            <input type="checkbox" checked={signup.consent} onChange={(e) => setSignup({ ...signup, consent: e.target.checked })} className="mt-0.5 h-5 w-5 shrink-0 accent-amber-300" />
                                            <span>Yes — send me Thoth updates by email and text, including when paid checkout opens.</span>
                                        </label>
                                        {signupErrors.consent && <p className="text-sm text-red-300">{signupErrors.consent}</p>}
                                        {error && <p className="rounded-xl border border-red-300/40 bg-red-300/10 px-3 py-2 text-sm text-red-100" role="alert">{error}</p>}
                                        <button type="submit" className="btn btn-gold w-full !min-h-[56px] text-base" disabled={busy === 'signup'}>
                                            {busy === 'signup' ? 'Registering…' : signup.plan === 'seeker' ? '𓂀 Register free as Seeker' : `𓂀 Pre-subscribe to ${PLANS.find((x) => x.key === signup.plan)?.name} — no charge today`}
                                        </button>
                                        <p className="text-center text-xs text-stone-500">Your email and phone are used only for Thoth updates and your subscription — never sold. Paid plans: this reserves your place only; checkout is coming soon and no payment is taken now.</p>
                                    </form>
                                )}
                                <button type="button" className="mt-5 text-sm font-semibold text-[#e7c476] underline cursor-pointer" onClick={() => setView('pricing')}>Compare plans &amp; pricing</button>
                            </div>
                        </div>
                    )}
                    {view === 'pricing' && (
                        <div className="flex-1 overflow-y-auto px-4 py-6 sm:px-8">
                            <div className="mx-auto flex w-full max-w-5xl flex-col items-center">
                                <ThothMark size={104} className="shadow-[0_0_36px_rgba(231,196,118,0.35)]" />
                                <h1 className="mt-4 text-center !text-4xl text-amber-50 sm:!text-5xl">Choose your path</h1>
                                <p className="mt-3 max-w-2xl text-center text-stone-300">Start free as a Seeker — for your writing, your business, and your personal goals. Soon you will connect your own email with permission and Thoth will organize your day for you; today, paste it in and he does it now. When Thoth becomes part of your daily work, step up to Scribe or Polymath. Sign up with your email and phone number: Seeker registration is immediate and free. Scribe and Polymath are pre-subscription — reserve your place now, checkout is coming soon, and no card is taken today.</p>
                                <div className="mt-6 flex rounded-full border border-white/15 bg-white/[0.04] p-1" role="group" aria-label="Billing period">
                                    {[['monthly', 'Monthly'], ['annual', 'Annual · save ~25%']].map(([key, label]) => (
                                        <button key={key} type="button" aria-pressed={billing === key} onClick={() => setBilling(key)}
                                            className={`min-h-[44px] rounded-full px-4 py-2 text-sm font-semibold cursor-pointer focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-amber-300/70 ${billing === key ? 'bg-[#e7c476] text-[#241a05]' : 'text-stone-200'}`}>{label}</button>
                                    ))}
                                </div>
                                <div className="mt-8 grid w-full gap-5 md:grid-cols-3">
                                    {PLANS.map((plan) => (
                                        <article key={plan.key} className={`card relative flex flex-col ${plan.popular ? 'border-amber-300/60 shadow-[0_0_36px_rgba(231,196,118,0.18)]' : ''}`}>
                                            {plan.popular && <span className="absolute -top-3 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full bg-[#e7c476] px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-[#241a05]">Most popular</span>}
                                            <h2 className="!text-3xl text-amber-50">{plan.name}</h2>
                                            <p className="mt-1 text-sm text-teal-200/90">{plan.tagline}</p>
                                            <p className="mt-5">
                                                <span className="font-display text-5xl text-amber-50">${billing === 'annual' ? plan.annual : plan.monthly}</span>
                                                <span className="text-stone-400"> / month</span>
                                            </p>
                                            <p className="mt-1 min-h-[20px] text-xs text-stone-500">{plan.monthly === 0 ? 'Free forever' : billing === 'annual' ? `Billed annually ($${plan.annual * 12}/year)` : 'Billed monthly · cancel anytime'}</p>
                                            <ul className="mt-5 flex flex-col gap-2.5 text-[15px] text-stone-200">
                                                {plan.features.map((f) => (
                                                    <li key={f} className="flex gap-2"><span aria-hidden="true" className="text-[#e7c476]">✓</span><span>{f}</span></li>
                                                ))}
                                            </ul>
                                            <button type="button" className={`btn mt-7 w-full ${plan.key === 'seeker' ? 'btn-ghost' : 'btn-gold'}`} onClick={() => openSignup(plan.key)}>
                                                {plan.key === 'seeker' ? 'Sign up free as Seeker' : `Pre-subscribe to ${plan.name}`}
                                            </button>
                                        </article>
                                    ))}
                                </div>
                                {waitlistPlan && (
                                    <section className="card mt-8 w-full max-w-xl border-amber-300/40" aria-live="polite">
                                        {waitlistDone ? (
                                            <p className="text-center text-amber-100">𓂀 You are on the {waitlistDone} waitlist. We will email you when checkout opens — nothing has been charged.</p>
                                        ) : (
                                            <>
                                                <h2 className="!text-2xl text-amber-50">{waitlistPlan} checkout is coming soon</h2>
                                                <p className="mt-2 text-sm text-stone-300">Payments are not live yet, so there is no card form and nothing to pay today. Leave an email and we will notify you first. Your email is stored only in this browser for now.</p>
                                                <form className="mt-4 flex flex-col gap-3 sm:flex-row" onSubmit={joinWaitlist}>
                                                    <label htmlFor="waitlist-email" className="sr-only">Email for {waitlistPlan} waitlist</label>
                                                    <input id="waitlist-email" type="email" required className="field min-w-0 grow" placeholder="you@example.com" value={waitlistEmail} onChange={(e) => setWaitlistEmail(e.target.value)} />
                                                    <button type="submit" className="btn btn-gold shrink-0">Join waitlist</button>
                                                </form>
                                            </>
                                        )}
                                    </section>
                                )}
                                <div className="mt-10 flex flex-col items-center gap-2"><LogoStamp size={72} /><p className="text-[11px] uppercase tracking-[0.25em] text-stone-500">Keeper of the Codex</p></div>
                                <p className="mt-8 max-w-2xl text-center text-xs text-stone-500">Honest note: Seeker is free today with a live brain, free account, and cloud saving. Scribe and Polymath are pre-subscription — checkout is not live yet, no card is taken, and nothing is charged. Prices shown are the planned launch prices.</p>
                            </div>
                        </div>
                    )}
                    {view === 'mission' && (<div className="flex-1 overflow-y-auto bg-black px-4 py-6 sm:px-8"><div className="mx-auto w-full max-w-5xl"><MissionControl /></div></div>)}
                    {view === 'agent-tasks' && (<div className="flex-1 overflow-y-auto bg-black px-4 py-6 sm:px-8"><div className="mx-auto w-full max-w-5xl"><AgentTasks account={account} onSignIn={() => setSidebarOpen(true)} onOpenVault={() => openTool('vault')} /></div></div>)}
                    {view === 'council' && (
                        <div className="flex-1 overflow-y-auto bg-black px-4 py-6 sm:px-8">
                            <div className="mx-auto w-full max-w-5xl">
                                <AgentCouncil speaking={speaking} mouthRef={mouthRef} activeId={activeAgent?.id} onTalk={talkAgent} onWork={workWithAgent} />
                            </div>
                        </div>
                    )}
                    {view === 'meet' && (
                        <div className="flex-1 overflow-y-auto px-4 py-6 sm:px-8">
                            <div className="mx-auto flex w-full max-w-5xl flex-col gap-14">
            <section aria-labelledby="thoth-intro" className="pt-2 sm:pt-6">
                <p className="text-xs uppercase tracking-[0.3em] text-teal-200/90">𓂀 Thoth AI — Your Living Codex Awaits</p>
                <h2 id="thoth-intro" className="mt-3 text-amber-50">The Arrival of Thoth</h2>
                <figure className="mt-5">
                    <video
                        src="/videos/thoth-intro.mp4"
                        poster="/images/poster-thoth-intro.jpg"
                        controls
                        playsInline
                        preload="metadata"
                        className="aspect-video w-full rounded-3xl border border-amber-300/30 bg-black object-cover shadow-2xl"
                        aria-label="Thoth AI cinematic introduction"
                    />
                    <figcaption className="mt-2 text-center text-sm text-stone-400">▶ Press play — the cinematic introduction to Thoth AI</figcaption>
                </figure>
            </section>
            <section>
                <div className="mb-8 grid items-center gap-6 sm:grid-cols-[1fr_320px]">
                    <div>
                <p className="text-xs uppercase tracking-[0.3em] text-teal-200/90">𓂀 The Scribe&apos;s Studio</p>
                <h1 className="mt-4 text-amber-50">
                    Thoth — AI Codex Builder <span className="text-[#e7c476]">&amp;</span> Manuscript Engine
                </h1>
                <p className="mt-5 max-w-3xl text-lg text-stone-300">
                    One creative studio for writers and builders. Keep a living <strong className="text-teal-200">Codex</strong> of
                    characters, places, and lore; draft a <strong className="text-teal-200">manuscript</strong> that remembers it;
                    and let the <strong className="text-teal-200">Project Alchemist</strong> turn ideas into buildable plans.
                    Named for Thoth, keeper of wisdom, and Seshat, keeper of memory and writing.
                </p>
                <div className="mt-7 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
                    <button type="button" onClick={openSpeak} className="btn btn-gold min-h-[56px] px-8 text-lg shadow-[0_8px_30px_rgba(231,196,118,0.35)]">
                        🗣 Speak with Thoth — ask him anything
                    </button>
                    <button type="button" onClick={() => { setTab('manuscript'); setView('studio'); }} className="btn btn-ghost">Discern my path</button>
                </div>
                <p className="mt-3 text-sm text-stone-400">Tap the gold button, type or talk, and Thoth answers — and speaks back.</p>
                    </div>
                    <figure>
                        <video
                            src="/videos/thoth-talking.mp4"
                            poster="/images/thoth-meditating.svg"
                            controls
                            playsInline
                            preload="metadata"
                            className="aspect-square w-full rounded-3xl border border-amber-300/30 bg-black object-cover shadow-2xl"
                            aria-label="Thoth introduces himself"
                        />
                        <figcaption className="mt-2 text-center text-sm text-stone-400">▶ Press play — Thoth introduces himself</figcaption>
                    </figure>
                </div>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                    <img src="/images/thoth-pyramids.svg" alt="Armored Thoth between black pyramids" className="h-36 w-full rounded-2xl border border-white/10 object-cover" />
                    <img src="/images/thoth-obelisk.svg" alt="Thoth in profile beside a black pyramid and obelisk" className="h-36 w-full rounded-2xl border border-white/10 object-cover" />
                    <img src="/images/thoth-obelisk-dark.svg" alt="Thoth at dusk beside a black pyramid and obelisk" className="h-36 w-full rounded-2xl border border-white/10 object-cover" />
                    <img src="/images/thoth-python.svg" alt="Thoth coding in Python, black and gold emblem" className="h-36 w-full rounded-2xl border border-white/10 object-cover" />
                </div>
            </section>

            <section aria-labelledby="meet-thoth">
                <h2 id="meet-thoth" className="text-amber-50">Meet Thoth</h2>
                <p className="mt-2 max-w-3xl text-stone-300">Every chamber of one polymath mind. Press play on any of them — videos load only when you tap.</p>
                <div className="mt-6 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
                    {[
                        ['/videos/thoth-agent.mp4', '/images/poster-thoth-agent.jpg', '🤖 The Working Agent', 'Give Thoth a task and watch him get it done — projects, outlines, chapters, Codex, plans, and exports.'],
                        ['/videos/thoth-creating-forging.mp4', '/images/poster-thoth-creating-forging.jpg', '✨ Creation Light — Forging', 'The light that plays while Thoth works on your task — the armored keeper rising between the pyramids.'],
                        ['/videos/thoth-creating-thinking.mp4', '/images/poster-thoth-creating-thinking.jpg', '✨ Creation Light — Thinking', 'Sacred geometry turning in gold while Thoth turns your complex question in the light.'],
                        ['/videos/thoth-creating-building.mp4', '/images/poster-thoth-creating-building.jpg', '✨ Creation Light — Building', 'Hands on the keys — code, graphic design, and promotion being forged.'],
                        ['/videos/thoth-creating-consulting.mp4', '/images/poster-thoth-creating-consulting.jpg', '✨ Creation Light — Consulting', 'Rising from meditation to consult the Codex and search for what is true.'],
                        ['/videos/thoth-scribe.mp4', '/images/poster-thoth-scribe.jpg', '✍️ The Scribe', 'Words become worlds — manuscripts, outlines, and chapters.'],
                        ['/videos/thoth-writer.mp4', '/images/thoth-pyramids.svg', 'The Writer', 'Bring me your story — manuscripts and the living Codex.'],
                        ['/videos/thoth-geometer.mp4', '/images/poster-thoth-geometer.jpg', '📐 The Geometer', 'Sacred geometry drawn in light — the pattern beneath all things.'],
                        ['/videos/thoth-geometry-gold.mp4', '/images/poster-thoth-geometry-gold.jpg', 'The Golden Ratio', 'Phi, pi, and the mathematics of creation.'],
                        ['/videos/thoth-geometry.mp4', '/images/thoth-obelisk.svg', 'Geometry & Mathematics', 'Deep study, made clear and beautiful.'],
                        ['/videos/thoth-inventor.mp4', '/images/poster-thoth-inventor.jpg', '⚡ The Inventor', 'Future thinking in the spirit of Tesla.'],
                        ['/videos/thoth-herald.mp4', '/images/poster-thoth-herald.jpg', '🎨 The Herald', 'Coding, graphic design, and promotion for your creation.'],
                        ['/videos/thoth-builder.mp4', '/images/thoth-python.svg', 'The Builder', 'From manuscript to machine — code, design, and promotion.']
                    ].map(([src, poster, title, blurb]) => (
                        <figure key={src} className="card !p-3">
                            <video src={src} poster={poster} controls playsInline preload="none" className="aspect-video w-full rounded-xl bg-black object-cover" aria-label={`${title} — Thoth commercial`} />
                            <figcaption className="px-2 pb-2 pt-3">
                                <span className="font-display text-xl text-amber-50">{title}</span>
                                <span className="mt-1 block text-sm text-stone-400">{blurb}</span>
                            </figcaption>
                        </figure>
                    ))}
                    <figure className="card !p-3">
                        <img src="/images/thoth-alchemist.jpg" alt="The Alchemist at work — a builder in a purple suit typing at a glowing keyboard against black marble" loading="lazy" className="aspect-video w-full rounded-xl bg-black object-cover" />
                        <figcaption className="px-2 pb-2 pt-3">
                            <span className="font-display text-xl text-amber-50">⚗️ The Alchemist at Work</span>
                            <span className="mt-1 block text-sm text-stone-400">The builder in his element — turning ideas into working creations.</span>
                        </figcaption>
                    </figure>
                </div>
            </section>
                            </div>
                        </div>
                    )}
                    {view === 'studio' && (
                        <div className="flex-1 overflow-y-auto px-4 py-6 sm:px-8">
                            <div className="mx-auto flex w-full max-w-5xl flex-col gap-10">
            <section id="discern" className="card scroll-mt-8">
                <h2 className="text-amber-50">Discern Creation Path</h2>
                <p className="mt-2 text-stone-300">Tell Thoth what you want to create. It will recommend writing or building, and set up the project form for you.</p>
                <div className="mt-5 flex flex-col gap-3 sm:flex-row">
                    <div className="grow">
                        <label htmlFor="goal" className="label">Your goal</label>
                        <input
                            id="goal"
                            className="field"
                            placeholder="e.g. I want to write a spiritual book about hidden wisdom…"
                            value={goal}
                            onChange={(e) => setGoal(e.target.value)}
                            onKeyDown={(e) => e.key === 'Enter' && discern()}
                        />
                    </div>
                    <button type="button" className="btn self-end" onClick={discern}>Discern path</button>
                </div>
                {discernMsg && <p className="mt-4 rounded-xl border border-teal-300/30 bg-teal-300/10 px-4 py-3 text-sm text-teal-100" role="status">{discernMsg}</p>}
            </section>
            <section id="studio" className="scroll-mt-8">
                <div className="flex flex-wrap items-end justify-between gap-3">
                    <div>
                        <h2 className="text-amber-50">Studio</h2>
                        <p className="mt-1 text-sm text-stone-400">Projects autosave in this browser (localStorage). Export to Markdown to keep a copy anywhere.</p>
                        {creationLightOn && liveCreationCtx && ['outline', 'chapter', 'alchemist'].includes(busy) && <div className="mt-4 [&>.creation-light]:ml-0"><CreationLight context={liveCreationCtx} /></div>}
                    </div>
                    {project && (
                        <p className="text-sm text-stone-300">
                            <span className="font-display text-xl text-[#e7c476]">{totalWords.toLocaleString()}</span> words in “{project.title}”
                        </p>
                    )}
                </div>

                {notice && <p className="mt-4 rounded-xl border border-amber-300/30 bg-amber-300/10 px-4 py-3 text-sm text-amber-100" role="status">{notice}</p>}
                {error && <p className="mt-4 rounded-xl border border-red-400/40 bg-red-500/10 px-4 py-3 text-sm text-red-200" role="alert">{error}</p>}

                <div className="mt-6 grid gap-6 lg:grid-cols-[320px_1fr]">
                    <div className="flex flex-col gap-6">
                        <div className="card">
                            <h3 className="text-amber-50">Projects</h3>
                            {!loaded && <p className="mt-3 text-sm text-stone-400">Loading your library…</p>}
                            <ul className="mt-4 flex flex-col gap-2">
                                {projects.map((p) => (
                                    <li key={p.id} className={`rounded-xl border px-3.5 py-3 ${project?.id === p.id ? 'border-amber-300/60 bg-amber-300/10' : 'border-white/10 bg-white/[0.03]'}`}>
                                        <button type="button" className="w-full text-left cursor-pointer" onClick={() => setActiveId(p.id)} aria-pressed={project?.id === p.id}>
                                            <span className="block font-display text-lg leading-tight text-stone-50">{p.title}</span>
                                            <span className="block text-xs uppercase tracking-wider text-teal-200/80">{p.type}</span>
                                        </button>
                                        <button type="button" className="tap-link mt-1 text-sm text-red-300 underline" onClick={() => { if (window.confirm(`Delete project “${p.title}”? This cannot be undone.`)) deleteProject(p.id); }}>
                                            Delete project
                                        </button>
                                    </li>
                                ))}
                            </ul>
                            {loaded && projects.length === 0 && <p className="mt-3 text-sm text-stone-400">No projects yet — create your first below.</p>}
                        </div>

                        <form className="card" onSubmit={createProject}>
                            <h3 className="text-amber-50">New project</h3>
                            <div className="mt-4 flex flex-col gap-4">
                                <div>
                                    <label htmlFor="new-title" className="label">Title</label>
                                    <input id="new-title" className="field" required placeholder="Working title" value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} />
                                </div>
                                <div>
                                    <label htmlFor="new-type" className="label">Type</label>
                                    <select id="new-type" className="field" value={draft.type} onChange={(e) => setDraft({ ...draft, type: e.target.value })}>
                                        {TYPES.map((t) => <option key={t}>{t}</option>)}
                                    </select>
                                </div>
                                <div>
                                    <label htmlFor="new-premise" className="label">Premise / idea</label>
                                    <textarea id="new-premise" className="field" rows={3} placeholder="What is this about, in a sentence or two?" value={draft.premise} onChange={(e) => setDraft({ ...draft, premise: e.target.value })} />
                                </div>
                                <div>
                                    <label htmlFor="new-style" className="label">Style</label>
                                    <input id="new-style" className="field" placeholder="Voice, tone, influences…" value={draft.style} onChange={(e) => setDraft({ ...draft, style: e.target.value })} />
                                </div>
                                <div>
                                    <label htmlFor="new-arc" className="label">Narrative arc</label>
                                    <input id="new-arc" className="field" placeholder="e.g. Fall → descent → return" value={draft.arc} onChange={(e) => setDraft({ ...draft, arc: e.target.value })} />
                                </div>
                                <button type="submit" className="btn btn-gold">Create project</button>
                            </div>
                        </form>
                    </div>

                    {project ? (
                        <div className="card">
                            <div className="grid gap-4 sm:grid-cols-2">
                                <div>
                                    <label htmlFor="p-title" className="label">Project title</label>
                                    <input id="p-title" className="field font-display text-lg" value={project.title} onChange={(e) => updateProject({ title: e.target.value })} />
                                </div>
                                <div>
                                    <label htmlFor="p-type" className="label">Type</label>
                                    <select id="p-type" className="field" value={project.type} onChange={(e) => updateProject({ type: e.target.value })}>
                                        {TYPES.map((t) => <option key={t}>{t}</option>)}
                                    </select>
                                </div>
                                <div className="sm:col-span-2">
                                    <label htmlFor="p-premise" className="label">Premise</label>
                                    <textarea id="p-premise" className="field" rows={2} value={project.premise} onChange={(e) => updateProject({ premise: e.target.value })} />
                                </div>
                                <div>
                                    <label htmlFor="p-style" className="label">Style</label>
                                    <input id="p-style" className="field" value={project.style} onChange={(e) => updateProject({ style: e.target.value })} />
                                </div>
                                <div>
                                    <label htmlFor="p-arc" className="label">Narrative arc</label>
                                    <input id="p-arc" className="field" value={project.arc} onChange={(e) => updateProject({ arc: e.target.value })} />
                                </div>
                            </div>

                            <div className="mt-6 flex flex-wrap items-center gap-2 [&>button]:shrink-0" role="tablist" aria-label="Project workspace">
                                {[
                                    ['manuscript', 'Manuscript'],
                                    ['codex', 'Codex'],
                                    ['alchemist', 'Alchemist']
                                ].map(([key, label]) => (
                                    <button
                                        key={key}
                                        type="button"
                                        role="tab"
                                        aria-selected={tab === key}
                                        id={key === 'codex' ? 'codex' : key === 'alchemist' ? 'alchemist' : undefined}
                                        className={`btn ${tab === key ? 'btn-gold' : 'btn-ghost'}`}
                                        onClick={() => setTab(key)}
                                    >
                                        {label}
                                    </button>
                                ))}
                                <button type="button" className="btn btn-ghost sm:ml-auto" onClick={() => exportMarkdown()}>Export Markdown</button>
                            </div>

                            {tab === 'manuscript' && (
                                <div className="mt-6 flex flex-col gap-6">
                                    <div>
                                        <div className="flex flex-wrap items-center justify-between gap-3">
                                            <h3 className="text-amber-50">Outline</h3>
                                            <button type="button" className="btn" disabled={!!busy} onClick={generateOutline}>
                                                {busy === 'outline' ? 'Summoning the Scribe…' : 'Generate outline'}
                                            </button>
                                        </div>
                                        <label htmlFor="outline" className="label mt-3">Editable outline (autosaved)</label>
                                        <textarea
                                            id="outline"
                                            className="field font-mono"
                                            rows={12}
                                            placeholder="Generate an outline, or write your own here. The Codex is sent as context so names and facts stay consistent."
                                            value={project.outline}
                                            onChange={(e) => updateProject({ outline: e.target.value })}
                                        />
                                    </div>

                                    <div>
                                        <div className="flex flex-wrap items-center justify-between gap-3">
                                            <h3 className="text-amber-50">Chapters</h3>
                                            <button
                                                type="button"
                                                className="btn btn-ghost"
                                                onClick={() =>
                                                    updateProject({
                                                        chapters: [
                                                            ...project.chapters,
                                                            { id: uid(), title: `Chapter ${project.chapters.length + 1}`, summary: '', content: '' }
                                                        ]
                                                    })
                                                }
                                            >
                                                Add chapter
                                            </button>
                                        </div>
                                        <div className="mt-4 flex flex-col gap-5">
                                            {project.chapters.map((chapter) => (
                                                <article key={chapter.id} className="rounded-2xl border border-white/10 bg-white/[0.03] p-4">
                                                    <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
                                                        <div>
                                                            <label htmlFor={`ch-title-${chapter.id}`} className="label">Chapter title</label>
                                                            <input
                                                                id={`ch-title-${chapter.id}`}
                                                                className="field"
                                                                value={chapter.title}
                                                                onChange={(e) =>
                                                                    updateProject({ chapters: project.chapters.map((c) => (c.id === chapter.id ? { ...c, title: e.target.value } : c)) })
                                                                }
                                                            />
                                                        </div>
                                                        <div className="flex items-end gap-2">
                                                            <button type="button" className="btn" disabled={!!busy} onClick={() => generateChapter(chapter)}>
                                                                {busy === 'chapter' ? 'Writing…' : 'Generate chapter'}
                                                            </button>
                                                            <button
                                                                type="button"
                                                                className="btn btn-danger"
                                                                onClick={() => { if (window.confirm(`Delete “${chapter.title}” and its draft? This cannot be undone.`)) updateProject({ chapters: project.chapters.filter((c) => c.id !== chapter.id) }); }}
                                                            >
                                                                Delete
                                                            </button>
                                                        </div>
                                                    </div>
                                                    <label htmlFor={`ch-summary-${chapter.id}`} className="label mt-3">Chapter summary</label>
                                                    <textarea
                                                        id={`ch-summary-${chapter.id}`}
                                                        className="field"
                                                        rows={2}
                                                        placeholder="What happens in this chapter?"
                                                        value={chapter.summary}
                                                        onChange={(e) =>
                                                            updateProject({ chapters: project.chapters.map((c) => (c.id === chapter.id ? { ...c, summary: e.target.value } : c)) })
                                                        }
                                                    />
                                                    <label htmlFor={`ch-content-${chapter.id}`} className="label mt-3">
                                                        Draft · {wordCount(chapter.content).toLocaleString()} words
                                                    </label>
                                                    <textarea
                                                        id={`ch-content-${chapter.id}`}
                                                        className="field"
                                                        rows={10}
                                                        placeholder="Generated drafts land here. Edit freely — everything autosaves."
                                                        value={chapter.content}
                                                        onChange={(e) =>
                                                            updateProject({ chapters: project.chapters.map((c) => (c.id === chapter.id ? { ...c, content: e.target.value } : c)) })
                                                        }
                                                    />
                                                </article>
                                            ))}
                                            {project.chapters.length === 0 && <p className="text-sm text-stone-400">No chapters yet. Add one, summarise it, and let the Scribe draft it.</p>}
                                        </div>
                                    </div>
                                </div>
                            )}

                            {tab === 'codex' && (
                                <div className="mt-6 flex flex-col gap-6">
                                    <p className="text-sm text-stone-300">
                                        Seshat&apos;s memory: characters, places, lore, and timeline facts. Every generation sends the Codex as
                                        context, so names and facts stay consistent across chapters.
                                    </p>
                                    <form
                                        className="grid gap-3 sm:grid-cols-[1fr_160px_auto]"
                                        onSubmit={(e) => {
                                            e.preventDefault();
                                            if (!codexDraft.name.trim()) return;
                                            updateProject({ codex: [{ id: uid(), ...codexDraft }, ...project.codex] });
                                            setCodexDraft({ name: '', category: 'Character', details: '' });
                                        }}
                                    >
                                        <div>
                                            <label htmlFor="codex-name" className="label">Name</label>
                                            <input id="codex-name" className="field" required placeholder="e.g. The Seeker" value={codexDraft.name} onChange={(e) => setCodexDraft({ ...codexDraft, name: e.target.value })} />
                                        </div>
                                        <div>
                                            <label htmlFor="codex-category" className="label">Category</label>
                                            <select id="codex-category" className="field" value={codexDraft.category} onChange={(e) => setCodexDraft({ ...codexDraft, category: e.target.value })}>
                                                {CATEGORIES.map((c) => <option key={c}>{c}</option>)}
                                            </select>
                                        </div>
                                        <button type="submit" className="btn btn-gold self-end">Add entry</button>
                                        <div className="sm:col-span-3">
                                            <label htmlFor="codex-details" className="label">Details</label>
                                            <textarea id="codex-details" className="field" rows={2} placeholder="Facts the AI must keep consistent…" value={codexDraft.details} onChange={(e) => setCodexDraft({ ...codexDraft, details: e.target.value })} />
                                        </div>
                                    </form>
                                    <div>
                                        <label htmlFor="codex-search" className="label">Search the Codex</label>
                                        <input id="codex-search" className="field" placeholder="Search names, categories, details…" value={codexSearch} onChange={(e) => setCodexSearch(e.target.value)} />
                                    </div>
                                    <ul className="grid gap-3 sm:grid-cols-2">
                                        {visibleCodex.map((entry) => (
                                            <li key={entry.id} className="rounded-2xl border border-white/10 bg-white/[0.03] p-4">
                                                <p className="font-display text-xl text-amber-50">{entry.name}</p>
                                                <p className="text-xs uppercase tracking-wider text-teal-200/80">{entry.category}</p>
                                                <p className="mt-2 text-sm text-stone-300">{entry.details}</p>
                                                <button
                                                    type="button"
                                                    className="tap-link mt-2 text-sm text-red-300 underline"
                                                    onClick={() => { if (window.confirm(`Delete Codex entry “${entry.name}”?`)) updateProject({ codex: project.codex.filter((e) => e.id !== entry.id) }); }}
                                                >
                                                    Delete entry
                                                </button>
                                            </li>
                                        ))}
                                    </ul>
                                    {visibleCodex.length === 0 && <p className="text-sm text-stone-400">No Codex entries match. Add your first character, place, or piece of lore above.</p>}
                                </div>
                            )}

                            {tab === 'alchemist' && (
                                <div className="mt-6 flex flex-col gap-5">
                                    <p className="text-sm text-stone-300">
                                        The Project Alchemist turns an idea into a plan: MVP features, a suggested stack, a file scaffold, and
                                        the first build tasks — saved on this project.
                                    </p>
                                    <div>
                                        <label htmlFor="alch-idea" className="label">Idea</label>
                                        <textarea
                                            id="alch-idea"
                                            className="field"
                                            rows={3}
                                            placeholder="What do you want to build?"
                                            value={project.alchemist.idea}
                                            onChange={(e) => updateProject({ alchemist: { ...project.alchemist, idea: e.target.value } })}
                                        />
                                    </div>
                                    <div className="grid gap-4 sm:grid-cols-2">
                                        <div>
                                            <label htmlFor="alch-style" className="label">Style / stack preference</label>
                                            <input
                                                id="alch-style"
                                                className="field"
                                                placeholder="e.g. Next.js, simple and cheap to run"
                                                value={project.alchemist.style}
                                                onChange={(e) => updateProject({ alchemist: { ...project.alchemist, style: e.target.value } })}
                                            />
                                        </div>
                                        <div>
                                            <label htmlFor="alch-context" className="label">Context</label>
                                            <input
                                                id="alch-context"
                                                className="field"
                                                placeholder="Audience, constraints, deadline…"
                                                value={project.alchemist.context}
                                                onChange={(e) => updateProject({ alchemist: { ...project.alchemist, context: e.target.value } })}
                                            />
                                        </div>
                                    </div>
                                    <div>
                                        <button type="button" className="btn btn-gold" disabled={!!busy} onClick={generateAlchemist}>
                                            {busy === 'alchemist' ? 'Transmuting…' : 'Invoke Project Alchemist'}
                                        </button>
                                    </div>
                                    <div>
                                        <label htmlFor="alch-output" className="label">Plan &amp; scaffold (editable, autosaved)</label>
                                        <textarea
                                            id="alch-output"
                                            className="field font-mono"
                                            rows={16}
                                            placeholder="Your project plan and starter scaffold will appear here."
                                            value={project.alchemist.output}
                                            onChange={(e) => updateProject({ alchemist: { ...project.alchemist, output: e.target.value } })}
                                        />
                                    </div>
                                </div>
                            )}
                        </div>
                    ) : (
                        <div className="card">
                            <h3 className="text-amber-50">Begin</h3>
                            <p className="mt-2 text-stone-300">Create a project on the left, or use Discern Creation Path above and Thoth will set it up for you.</p>
                        </div>
                    )}
                </div>
            </section>
                            </div>
                        </div>
                    )}
            </main>
        </div>
    );
}
