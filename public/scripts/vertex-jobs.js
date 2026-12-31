import { chat, chat_metadata, characters, name2, deleteLastMessage, reloadCurrentChat, getCurrentChatId, getRequestHeaders, getGeneratingApi, getGeneratingModel, main_api, this_chid } from '../script.js';
import { chatAnchor } from './util/chat-anchor.js';
import { horde_settings } from './horde.js';
import { selected_group, group_generation_id } from './group-chats.js';
import { chatCompletionStream, getStreamingReply, oai_settings } from './openai.js';
import { resolveSecretKey, secret_state } from './secrets.js';
import { getTextGenServer } from './textgen-settings.js';
import { getCurrentUserHandle } from './user.js';
import { copyText, getStringHash, uuidv4 } from './utils.js';
import { isMobile } from './RossAscends-mods.js';
import { eventSource, event_types } from './events.js';
import { ToolManager } from './tool-calling.js';
import { Popup, POPUP_TYPE } from './popup.js';
import { t } from './i18n.js';
import EventSourceStream from './sse-stream.js';

const api = '/api/backends/chat-completions/generation-jobs';
export const chatCompletionGenerateUrl = '/api/backends/chat-completions/generate';
const key = () => 'linpeak.vertex.job.' + getCurrentUserHandle();
const preference = () => key() + '.enabled';
const delivery = Symbol('generation job');
const streamDetails = Symbol('streamed result');
export const savedChatReply = Symbol('reply already in the chat file');
export const generationOrigin = data => data?.[delivery];
export const generationStreamDetails = data => data?.[streamDetails];
let active;
let wake;
let pageId;
const element = id => document.getElementById(id);

function pending() {
    try {
        const job = JSON.parse(localStorage.getItem(key()));
        return job?.id ? { mainApi: 'openai', source: 'vertexai', ...job } : null;
    } catch { return null; }
}
function store(job) { localStorage.setItem(key(), JSON.stringify(job)); }
function update(job, phase) {
    job.phase = phase;
    if (job.id && pending()?.id === job.id) store(job);
}
function status(text) {
    const output = element('vertex_job_status');
    if (output.textContent !== text) output.textContent = text;
}
function chatKey() {
    const id = getCurrentChatId();
    pageId ??= uuidv4();
    return JSON.stringify([selected_group || '', characters[this_chid]?.avatar || '', id || pageId, chat_metadata.integrity || '']);
}
export function vertexChatAnchor(count = chat.length, last = chat[count - 1]) {
    return chatAnchor(count, last);
}
export function hasOriginalRegeneratedReply(job) {
    return job.type === 'regenerate' && job.replaced === vertexChatAnchor() && job.anchor === vertexChatAnchor(chat.length - 1);
}
function sameChat(job) {
    if (job.target?.group) return String(selected_group) === String(JSON.parse(job.chat)[0]) && getCurrentChatId() === job.target.file && chat_metadata.integrity === job.target.integrity;
    return job.chat === chatKey();
}

function autosavedTail(job) {
    const last = chat.at(-1);
    return last?.extra?.linpeak_job === job.id && last.extra.linpeak_autosaved && chat_metadata.linpeak_revision === job.id
        && job.anchor === vertexChatAnchor(chat.length - 1);
}

function matches(job) {
    return sameChat(job) && (job.anchor === vertexChatAnchor() || hasOriginalRegeneratedReply(job) || autosavedTail(job));
}

export function acceptSavedRevision(job) {
    if (job?.saved && sameChat(job)) chat_metadata.linpeak_revision = job.id;
}

export function savedRevisionAcknowledged(job) {
    return !job?.saved || (sameChat(job) && !!chat_metadata.linpeak_revision && chat_metadata.linpeak_revision !== job.id);
}

function makeTarget(job) {
    const file = getCurrentChatId();
    if (!file || !chat_metadata.integrity) return;
    return { file, name: name2, avatar: characters[this_chid]?.avatar || '', group: !!selected_group,
        groupGenerationId: group_generation_id, integrity: chat_metadata.integrity, revision: chat_metadata.linpeak_revision,
        anchor: job.anchor, replaced: job.replaced, type: job.type || 'normal', source: job.source, model: job.model, showThoughts: job.showThoughts };
}

async function alreadyWritten(job) {
    if (!job.target) return false;
    if (sameChat(job) && chat.some(message => message.extra?.linpeak_job === job.id)) return true;
    const res = await checked(await fetch(api + '/saved/' + encodeURIComponent(job.id), { ...post(job.target), signal: AbortSignal.timeout(15000) }));
    return (await res.json()).saved;
}

async function showSaved(job, canFinishLater = false) {
    update(job, canFinishLater ? 'stored' : 'saved');
    status(t`Reply saved in the original chat.`);
    // A suspended page may still show yesterday's pre-generation snapshot.
    if (matches(job) && !chat.some(message => message.extra?.linpeak_job === job.id)) await reloadCurrentChat();
    controls();
    return savedChatReply;
}

function connectionKey() {
    const source = getGeneratingApi();
    const settings = oai_settings;
    let endpoint;
    if (main_api === 'koboldhorde') endpoint = horde_settings.models;
    else if (main_api === 'textgenerationwebui') endpoint = getTextGenServer();
    else if (main_api === 'kobold') endpoint = element('api_url_text')?.value;
    else if (main_api === 'openai') {
        endpoint = [settings.reverse_proxy || ''];
        if (source === 'custom') endpoint.push(settings.custom_url || '');
        if (source === 'azure_openai') endpoint.push(settings.azure_base_url || '', settings.azure_deployment_name || '');
        if (source === 'vertexai') endpoint.push(settings.vertexai_region || 'global', settings.vertexai_auth_mode || 'express', settings.vertexai_express_project_id || '');
    }
    const secret = resolveSecretKey();
    const entries = secret_state[secret];
    const activeId = Array.isArray(entries) ? entries.find(entry => entry.active)?.id : null;
    const revision = secret ? localStorage.getItem(key() + '.revision.' + secret) : null;
    const selectedModel = main_api === 'koboldhorde' ? '' : getGeneratingModel();
    return getStringHash(JSON.stringify([main_api, source, selectedModel || '', endpoint, activeId || null, revision]));
}
export function isOriginalConnection(job) {
    if (!job) return true;
    if (job.connection !== undefined) return job.source === getGeneratingApi() && job.connection === connectionKey();
    return main_api === job.mainApi && getGeneratingApi() === job.source && getGeneratingModel() === job.model;
}

export function captureGenerationOrigin() {
    return { mainApi: main_api, source: getGeneratingApi(), model: getGeneratingModel(), connection: connectionKey(),
        showThoughts: !!oai_settings.show_thoughts, chat: chatKey(), anchor: vertexChatAnchor() };
}

export function backgroundGenerationEnabled(type) {
    const pref = localStorage.getItem(preference());
    return (pref === null ? isMobile() : pref === 'true') && ['openai', 'textgenerationwebui', 'kobold', 'novel', 'koboldhorde'].includes(main_api)
        && [undefined, 'normal', 'regenerate'].includes(type);
}

export function hasPendingVertexJob() {
    const job = pending();
    return job && ['waiting', 'cancel', 'needs-tool', 'claimed', 'conflict'].includes(job.phase);
}

function controls() {
    const job = pending();
    element('vertex_job_bar').hidden = !active && !job;
    element('generation_job_origin').textContent = job ? [job.source, job.model].filter(Boolean).join(' · ') : '';
    element('vertex_job_time').hidden = job?.phase !== 'waiting';
    const expiry = element('generation_job_expiry');
    expiry.hidden = !job?.resultExpiresAt || !['delivered', 'claimed', 'needs-tool'].includes(job.phase);
    if (!expiry.hidden) {
        const time = new Date(job.resultExpiresAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        expiry.textContent = t`Temporary copy until ${time}`;
    }
    element('vertex_job_cancel').hidden = !(job?.phase === 'waiting' || job?.phase === 'cancel');
    element('vertex_job_open').hidden = !!active || !job || ['cancel', 'expired', 'saved', 'stored'].includes(job.phase);
    element('vertex_job_dismiss').hidden = !job || !['claimed', 'delivered', 'needs-tool', 'expired', 'saved', 'stored', 'conflict'].includes(job.phase);
}

function url(job, suffix = '') { return api + '/' + encodeURIComponent(job.id) + suffix; }
function post(body) { return { method: 'POST', headers: getRequestHeaders(), body: JSON.stringify(body) }; }
async function checked(response) {
    if (response.ok) return response;
    const error = new Error(t`Generation task returned HTTP ${response.status}.`);
    error.status = response.status;
    throw error;
}

// Only polling, downloading a saved result, and an idempotent claim can reconnect.
// The provider-starting POST is never repeated, including when its receipt is lost.
async function readWhileConnected(operation, job) {
    let retryMs = 1500;
    for (;;) {
        if (job.phase === 'cancel' || pending()?.phase === 'cancel') throw new DOMException('Stopped', 'AbortError');
        try { return await operation(); } catch (err) {
            const temporary = [408, 425, 429, 502, 503, 504].includes(err.status);
            if (!temporary && !(err instanceof TypeError) && err.name !== 'TimeoutError') throw err;
            status(t`Connection lost. Reconnecting to the same task…`);
            await pause(retryMs);
            retryMs = Math.min(retryMs * 2, 15000);
        }
    }
}
function pause(ms) {
    return new Promise(resolve => {
        const timer = ms ? setTimeout(finish, ms) : null;
        function finish() { clearTimeout(timer); if (wake === finish) wake = null; resolve(); }
        wake = finish;
    });
}

async function stop(job = pending()) {
    if (!job?.id || ['claimed', 'delivered', 'expired'].includes(job.phase)) return;
    if (active?.id === job.id) active.phase = 'cancel';
    update(job, 'cancel');
    wake?.();
    status(t`Stopping the generation…`);
    try {
        const res = await fetch(url(job), { method: 'DELETE', headers: getRequestHeaders(), signal: AbortSignal.timeout(15000) });
        if (!res.ok && res.status !== 404) await checked(res);
        if (pending()?.id === job.id) localStorage.removeItem(key());
        status('');
    } catch {
        status(t`Stop pending. Reconnect to confirm cancellation.`);
    }
    controls();
}

async function decodeResult(response, bytes, job) {
    const prefix = new TextDecoder().decode(bytes.slice(0, 256)).trimStart();
    if (!response.ok || !job.stream || prefix.startsWith('{') || prefix.startsWith('[')) {
        const body = new TextDecoder().decode(bytes);
        let value;
        try {
            value = JSON.parse(body);
        } catch {
            throw new Error(response.ok ? t`The provider returned an incomplete reply.` : t`Generation task returned HTTP ${response.status}.`);
        }
        if (!response.ok || value?.error) throw new Error(value?.error?.message || value?.message || value?.response || t`Generation failed.`);
        return value;
    }
    const parser = new EventSourceStream();
    const pipe = new Response(bytes).body.pipeTo(parser.writable);
    const google = ['vertexai', 'makersuite'].includes(job.source);
    const parts = [];
    const toolCalls = [];
    const choices = [];
    const state = { reasoning: '', images: [], signature: '', toolSignatures: {} };
    let finished = false;
    let googleReason = '';
    const reader = parser.readable.getReader();
    try {
        for (;;) {
            const { value, done } = await reader.read();
            if (done) break;
            if (value.data === '[DONE]') { if (!google) finished = true; continue; }
            const data = JSON.parse(value.data);
            if (data.error) throw new Error(data.error.message || t`Generation failed.`);
            if (job.mainApi !== 'openai') {
                const variants = data.choices?.length ? data.choices : [data];
                for (const variant of variants) {
                    const index = variant.index || 0;
                    if (!Number.isSafeInteger(index) || index < 0 || index > 127) throw new Error('Invalid streamed choice index');
                    choices[index] = (choices[index] || '') + (variant.text ?? variant.delta?.content ?? variant.token ?? variant.content ?? '');
                    if (!index) state.reasoning += variant.reasoning ?? variant.delta?.reasoning ?? variant.delta?.reasoning_content ?? variant.thinking ?? '';
                }
                continue;
            }
            if (!google) {
                if (data.type === 'message_stop' || data.type === 'message-end' || data.choices?.some(c => !c.index && c.finish_reason)) finished = true;
                const fragments = data.choices?.length ? data.choices.map(choice => ({ chunk: { ...data, choices: [choice] }, index: choice.index || 0 })) : [{ chunk: data, index: 0 }];
                for (const { chunk, index } of fragments) {
                    if (!Number.isSafeInteger(index) || index < 0 || index > 127) throw new Error('Invalid streamed choice index');
                    choices[index] = (choices[index] || '') + getStreamingReply(chunk, index ? { reasoning: '', images: [], toolSignatures: {} } : state, {
                        chatCompletionSource: job.source, overrideShowThoughts: !index && job.showThoughts,
                    });
                }
                if (data.type !== 'message-start' || data.delta?.message?.tool_calls) {
                    ToolManager.parseToolCalls(toolCalls, data, state.toolSignatures, true);
                }
                continue;
            }
            const candidate = data.candidates?.[0];
            if (candidate?.finishReason && candidate.finishReason !== 'FINISH_REASON_UNSPECIFIED') {
                finished = true;
                googleReason = candidate.finishReason;
            }
            for (const part of candidate?.content?.parts || []) {
                const previous = parts.at(-1);
                if (typeof part.text === 'string' && typeof previous?.text === 'string'
                    && !!part.thought === !!previous.thought && !part.thoughtSignature && !part.functionCall && !part.inlineData) {
                    previous.text += part.text;
                } else parts.push(part);
            }
        }
    } finally {
        await reader.cancel().catch(() => {});
        reader.releaseLock();
        await pipe.catch(() => {});
    }
    if (job.mainApi !== 'openai') {
        if (!choices.length) throw new Error(t`The provider returned an incomplete reply.`);
        const result = job.mainApi === 'kobold' ? { results: [{ text: choices[0] }] } : job.mainApi === 'novel' ? { output: choices[0] }
            : job.textGenType === 'llamacpp' ? Array.from(choices, text => ({ content: text || '' }))
                : { choices: Array.from(choices, (text, index) => ({ text: text || '', index })) };
        result[streamDetails] = state;
        return result;
    }
    if (!google) {
        const calls = ToolManager.getToolCallsFromData(toolCalls, true) || [];
        if ((!choices[0] && !state.reasoning && !state.images.length && !calls.length) || (calls.length && !finished)) {
            throw new Error(t`The provider returned an incomplete reply.`);
        }
        const result = { choices: Array.from(choices, (content, index) => ({ index, message: { content: content || '' } })) };
        if (calls.length) {
            for (const call of calls) {
                if (!call?.function?.name) throw new Error(t`The provider returned an incomplete reply.`);
                if (typeof call.function.arguments === 'string' && call.function.arguments) JSON.parse(call.function.arguments);
            }
            result.choices[0].message.tool_calls = calls;
        }
        result[streamDetails] = state;
        return result;
    }
    if (!finished || !parts.length || parts.some(part => part.functionCall &&
        (googleReason !== 'STOP' || part.functionCall.willContinue || part.functionCall.partialArgs))) {
        throw new Error(t`The provider returned an incomplete reply.`);
    }
    const content = parts.filter(p => !p.thought && typeof p.text === 'string').map(p => p.text).join('');
    return { choices: [{ message: { content } }], responseContent: { parts } };
}

function outputPresetKey() {
    const settings = oai_settings.extensions?.SPreset?.OutputPreprocessing;
    return settings?.enabled ? getStringHash(JSON.stringify([oai_settings.preset_settings_openai, settings])) : null;
}

// A detached stream has no live StreamingProcessor for SPreset to wrap. Replay the
// complete frames through the installed preset's own formatter before dispatching tools.
async function applyOutputPreset(data, bytes, job) {
    if (job.outputPreset == null) return data;
    const requiresFormatting = job.consumeTools !== false && (ToolManager.getToolCallsFromData(data, true) || []).length > 0;
    function unavailable() {
        if (requiresFormatting) throw new Error('输出预设暂不可用。已保留回复，未执行工具。');
        return data;
    }
    if (job.outputPreset !== outputPresetKey() || !isOriginalConnection(job)) return unavailable();
    const preset = globalThis;
    const settings = preset.normalizeSPresetOutputPreprocessing?.(oai_settings.extensions.SPreset.OutputPreprocessing);
    if (!settings?.enabled || !preset.validateSPresetOutputPreprocessing?.(settings.script)?.valid) return unavailable();
    if (!job.stream) {
        return settings.consumeToolCalls ? await preset.consumeSPresetToolCallsFromResponse?.(data, settings) || unavailable() : data;
    }
    if (!preset.wrapSPresetOutputGenerator || !Array.isArray(data.choices)) return unavailable();
    const packets = chatCompletionStream(new Response(bytes), new EventSourceStream(), data.choices.length > 1);
    let last;
    for await (const packet of preset.wrapSPresetOutputGenerator(packets, settings)()) last = packet;
    if (!last) return unavailable();
    const originalText = data.choices[0]?.message?.content;
    const consumed = settings.consumeToolCalls && !last.toolCalls?.length;
    for (const [index, choice] of data.choices.entries()) {
        choice.message.content = index ? last.swipes?.[index - 1] ?? choice.message.content : last.text;
        if (consumed) delete choice.message.tool_calls;
    }
    if (data.responseContent?.parts) {
        const parts = data.responseContent.parts.filter(part => !(consumed && part.functionCall));
        if (originalText === last.text) data.responseContent.parts = parts;
        else {
            data.responseContent.parts = parts.filter(part => part.thought || typeof part.text !== 'string');
            if (last.text) data.responseContent.parts.push({ text: last.text });
        }
    }
    data[streamDetails] = last.state ?? data[streamDetails];
    return data;
}

async function result(job, forDelivery = false) {
    // Buffer a complete download before decoding or claiming it. A lost GET has no side effects.
    const { res, bytes } = await readWhileConnected(async () => {
        const res = await fetch(url(job, '/result'), { cache: 'no-store', signal: AbortSignal.timeout(90000) });
        if (!res.ok && !res.headers.has('X-Linpeak-Job-Result')) await checked(res);
        return { res, bytes: await res.arrayBuffer() };
    }, job);
    const data = await decodeResult(res, bytes, job);
    if (forDelivery && matches(job)) {
        try { return await applyOutputPreset(data, bytes, job); } catch (error) {
            update(job, 'needs-tool');
            throw new Error('输出预设处理失败。已暂停工具执行，请查看任务副本。', { cause: error });
        }
    }
    return data;
}

async function foreground(job) {
    while (document.hidden) {
        if (job.phase === 'cancel' || pending()?.phase === 'cancel') throw new DOMException('Stopped', 'AbortError');
        await pause();
    }
}

async function receive(job) {
    let meta;
    for (;;) {
        await foreground(job);
        try {
            meta = await readWhileConnected(async () => (await checked(await fetch(url(job), { cache: 'no-store', signal: AbortSignal.timeout(15000) }))).json(), job);
        } catch (error) {
            if (error.status === 404 && await readWhileConnected(() => alreadyWritten(job), job)) return showSaved(job);
            throw error;
        }
        if (meta.state === 'conflict') {
            update(job, 'conflict');
            throw new Error(t`The reply was kept in a recovery copy. Open it to read the result.`);
        }
        job.saved = !!meta.saved;
        if (job.saved && (!matches(job) || meta.state === 'claimed')) return showSaved(job, meta.state === 'ready');
        if (!document.hidden) {
            const seconds = Math.max(0, Math.floor((Date.now() - job.started) / 1000));
            element('vertex_job_time').textContent = Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
        }
        if (meta.state === 'ready') {
            if (job.mainApi === 'openai' && typeof meta.stream === 'boolean') {
                job.stream = meta.stream;
                job.source = meta.source || job.source;
                job.model = meta.model || job.model;
            }
            if (meta.saveFailed) toastr.warning(t`Could not write the reply to disk. Check available storage.`);
            job.resultExpiresAt = meta.expiresAt;
            break;
        }
        if (meta.state === 'claimed') {
            update(job, 'claimed');
            throw new Error(t`This result has already been picked up. You can view it without running tools again.`);
        }
        if (meta.state === 'failed') {
            update(job, 'expired');
            throw new Error(t`The provider disconnected or exceeded the recovery limit.`);
        }
        status(meta.state === 'reserved' ? t`Waiting for submission confirmation…` : meta.tool ? t`Received a tool call. Waiting for completion…` : meta.thought ? t`Receiving model reasoning…`
            : meta.bytes ? t`Receiving the reply…` : job.stream ? t`Submitted. Waiting for the first model data…` : t`Submitted. Waiting for the complete reply…`);
        await pause(1000);
    }
    let data;
    try { data = await result(job, true); } catch (error) {
        if (error.name !== 'AbortError' && job.phase !== 'needs-tool') update(job, 'expired');
        throw error;
    }
    if (!matches(job)) throw new Error(t`Open the original chat to receive this reply.`);
    await foreground(job);
    if (!matches(job)) throw new Error(t`The chat changed.`);
    if (job.mainApi === 'koboldhorde' && data.model) job.model = data.model;
    const calls = job.mainApi === 'openai' ? ToolManager.getToolCallsFromData(data) || [] : [];
    if (calls.length) {
        const names = new Set(ToolManager.tools.map(tool => tool.toFunctionOpenAI().function.name));
        if (!job.canPerformToolCalls || calls.some(call => !names.has(call.function?.name))) {
            if (job.saved) return showSaved(job);
            update(job, 'needs-tool');
            throw new Error(t`The required tool is unavailable. Open the saved reply to read its complete arguments.`);
        }
    }
    const consumer = uuidv4();
    try {
        await readWhileConnected(async () => checked(await fetch(url(job, '/claim'), { ...post({ consumer }), signal: AbortSignal.timeout(15000) })), job);
    } catch (error) {
        if (error.status === 409) {
            update(job, 'claimed');
            throw new Error(t`This result has already been picked up. You can view it without running tools again.`);
        }
        throw error;
    }
    update(job, 'claimed');
    if (!matches(job)) throw new Error(t`The chat changed. The saved result is available to view.`);
    if (autosavedTail(job)) {
        // Until the completed browser result is ready to save, stale writes must be rejected.
        chat_metadata.linpeak_revision = job.target.revision;
        await deleteLastMessage();
    }
    data[delivery] = job;
    status(t`Applying the completed reply…`);
    return data;
}

export async function runVertexJob(payload, options, signal) {
    if (active || hasPendingVertexJob()) throw new Error(t`A generation task is already pending.`);
    const origin = options.mainApi ? options : { ...captureGenerationOrigin(), ...options };
    const job = { ...origin, outputPreset: origin.mainApi === 'openai' ? outputPresetKey() : null, source: payload.chat_completion_source || origin.source,
        model: payload.model || payload.models?.join(', ') || origin.model, textGenType: payload.api_type,
        stream: !!(payload.stream ?? payload.streaming), started: Date.now(), phase: 'waiting' };
    job.consumeTools = !!oai_settings.extensions?.SPreset?.OutputPreprocessing?.consumeToolCalls;
    job.target = makeTarget(job);
    const previous = pending();
    if (['delivered', 'expired', 'saved', 'stored'].includes(previous?.phase)) {
        void fetch(url(previous), { method: 'DELETE', headers: getRequestHeaders() }).catch(() => {});
    }
    active = job;
    const cancel = () => { if (job.id && job.phase === 'waiting') void stop(job); };
    try {
        const res = await fetch(api, { ...post({ target: job.target }), signal: AbortSignal.timeout(15000) });
        if (res.status === 409) throw new Error(t`The original chat changed before submission. Reopen it and send again.`);
        await checked(res);
        const reservation = await res.json();
        job.id = reservation.id;
        store(job);
        controls();
        signal.addEventListener('abort', cancel, { once: true });
        if (signal.aborted) { await stop(job); throw new DOMException('Stopped', 'AbortError'); }
        if (!matches(job)) { await stop(job); throw new Error(t`The chat changed.`); }
        status(t`Submitting the generation…`);
        try {
            let startUrl = url(job, '/start');
            if (job.mainApi !== 'openai') startUrl += '?transport=' + encodeURIComponent(job.mainApi);
            else if (reservation.chatCompletionStart) startUrl = chatCompletionGenerateUrl + '?backgroundJob=' + encodeURIComponent(job.id);
            await checked(await fetch(startUrl, { ...post(payload), signal: AbortSignal.timeout(120000) }));
        } catch (err) {
            if (!(err instanceof TypeError) && err.name !== 'TimeoutError') throw err;
        }
        return await receive(job);
    } catch (error) {
        handleError(job, error);
        throw error;
    } finally {
        signal.removeEventListener('abort', cancel);
        active = null;
        controls();
    }
}

function handleError(job, error) {
    if (error.name === 'AbortError') return;
    if (error.status === 404 || error.status === 400 || error.status === 429) update(job, 'expired');
    const message = error.status === 404 ? t`Task expired or Termux restarted.`
        : error.status === 429 && !job.id ? '后台任务暂时已满，请在“任务与恢复”中检查运行中的任务和已保存副本。请求尚未提交给模型。'
            : error.message;
    status(message);
    if (!job.id) toastr.error(message);
    controls();
}

async function view(job) {
    const meta = await (await checked(await fetch(url(job), { cache: 'no-store', signal: AbortSignal.timeout(15000) }))).json();
    let data;
    if (meta.state === 'conflict') {
        const res = await checked(await fetch(url(job, '/result'), { cache: 'no-store', signal: AbortSignal.timeout(90000) }));
        data = await res.json();
    } else if (['claimed', 'ready'].includes(meta.state)) {
        data = await result(job);
    } else {
        status(t`The result is not ready yet.`);
        return;
    }
    const field = document.createElement('textarea');
    field.readOnly = true;
    field.className = 'wide100p';
    field.rows = 15;
    field.value = JSON.stringify(data.responseContent || data, null, 2);
    const panel = document.createElement('section');
    const copy = document.createElement('button');
    copy.className = 'menu_button';
    copy.type = 'button';
    copy.textContent = '复制正文或工具参数';
    copy.onclick = () => copyText(data.mes || data.choices?.[0]?.message?.content || data.raw || field.value);
    if (data.interrupted) {
        const note = document.createElement('p');
        note.textContent = '连接中断，下方是已收到的原始片段。未执行工具，也不会自动续发。';
        panel.append(note);
    }
    panel.append(field, copy);
    await new Popup(panel, POPUP_TYPE.TEXT).show();
}

export function initVertexJobs(applyRecovered) {
    const setting = element('vertex_job_enabled');
    setting.checked = localStorage.getItem(preference()) === null ? isMobile() : localStorage.getItem(preference()) === 'true';
    let initialized = false;
    eventSource.on(event_types.APP_READY, () => {
        setting.checked = localStorage.getItem(preference()) === null ? isMobile() : localStorage.getItem(preference()) === 'true';
        initialized = true;
    });
    for (const event of [event_types.SECRET_WRITTEN, event_types.SECRET_EDITED, event_types.SECRET_ROTATED, event_types.SECRET_DELETED]) {
        eventSource.on(event, secret => localStorage.setItem(key() + '.revision.' + secret, uuidv4()));
    }
    setting.onchange = () => localStorage.setItem(preference(), String(setting.checked));
    element('vertex_job_cancel').onclick = () => stop(active || pending());
    element('vertex_job_dismiss').onclick = () => {
        const job = pending();
        if (!job || !['claimed', 'delivered', 'needs-tool', 'expired', 'saved', 'stored', 'conflict'].includes(job.phase)) return;
        localStorage.removeItem(key());
        void fetch(url(job), { method: 'DELETE', headers: getRequestHeaders() }).catch(() => {});
        status('');
        controls();
    };
    async function reconnect(manual = false, retryFormatting = false) {
        wake?.();
        const job = pending();
        if (job?.resultExpiresAt <= Date.now() && ['claimed', 'delivered', 'needs-tool'].includes(job.phase)) update(job, job.saved ? 'saved' : 'expired');
        controls();
        if (!initialized || !job) return;
        if (job.phase === 'cancel') return stop(job);
        if (active) return;
        if (job.phase === 'saved' || (job.phase === 'stored' && !sameChat(job))) { status(t`Reply saved in the original chat.`); return; }
        if (job.phase === 'conflict') {
            status(t`The reply was kept in a recovery copy. Open it to read the result.`);
            if (manual) await view(job).catch(error => handleError(job, error));
            return;
        }
        if (job.phase === 'expired') {
            status(t`Task expired or Termux restarted.`);
            if (manual) { localStorage.removeItem(key()); controls(); }
            return;
        }
        if (job.phase === 'needs-tool') {
            if (!retryFormatting) {
                if (manual) await view(job).catch(error => handleError(job, error));
                return;
            }
            if (!matches(job) || !isOriginalConnection(job) || (job.outputPreset != null && job.outputPreset !== outputPresetKey())) {
                toastr.warning('请先切回原聊天、连接和输出预设。');
                return;
            }
            update(job, 'waiting');
        }
        if (job.phase === 'claimed' || job.phase === 'delivered') {
            status(t`Reply picked up. Saved copy available.`);
            if (manual) await view(job).catch(error => handleError(job, error));
            return;
        }
        if (!matches(job)) {
            if (job.target) {
                const meta = await fetch(url(job), { cache: 'no-store', signal: AbortSignal.timeout(15000) })
                    .then(res => res.ok ? res.json() : null).catch(() => null);
                if (meta?.state === 'conflict') {
                    update(job, 'conflict');
                    status(t`The reply was kept in a recovery copy. Open it to read the result.`);
                    controls();
                    if (manual) await view(job).catch(error => handleError(job, error));
                    return;
                }
                if (meta?.saved || (!meta && await alreadyWritten(job).catch(() => false))) {
                    // A chat load can finish while its status request is in flight.
                    if (active || pending()?.id !== job.id || !['waiting', 'stored'].includes(pending()?.phase)) return;
                    if (meta?.state === 'ready' && matches(job)) { void reconnect(); return; }
                    await showSaved(job, meta?.state === 'ready');
                    return;
                }
            }
            status(t`Open the original chat to receive this reply.`);
            if (manual) await view(job).catch(error => handleError(job, error));
            return;
        }
        active = job;
        controls();
        try {
            await applyRecovered(job, async () => {
                const data = await receive(job);
                active = null;
                return data;
            });
        } catch (error) {
            handleError(job, error);
        } finally {
            if (active === job) active = null;
            controls();
        }
    }
    element('vertex_job_open').onclick = () => reconnect(true);
    element('linpeak_transfer').onclick = async () => (await import('./chat-transfer.js')).transferChat();
    element('linpeak_tasks').onclick = async () => {
        const panel = document.createElement('section');
        const draw = async () => {
            const list = await (await checked(await fetch(api, { cache: 'no-store', signal: AbortSignal.timeout(15000) }))).json();
            panel.replaceChildren();
            const title = document.createElement('h3');
            title.textContent = list.length ? '后台任务与恢复副本' : '没有待处理的任务';
            panel.append(title);
            for (const row of list) {
                const item = document.createElement('article');
                const line = document.createElement('p');
                const phase = { reserved: '等待提交', running: '正在生成', saving: '正在保存', ready: '已接收', claimed: '已领取', failed: '中断', conflict: '恢复副本' };
                line.textContent = [phase[row.state] || row.state, row.model, row.saved && '已保存', row.started && new Date(row.started).toLocaleString(),
                    row.firstMs != null && '首包 ' + row.firstMs + ' ms', row.lastMs != null && '末包 ' + row.lastMs + ' ms', row.bytes && row.bytes + ' B'].filter(Boolean).join(' · ');
                item.append(line);
                const add = (label, action) => {
                    const b = document.createElement('button');
                    b.className = 'menu_button';
                    b.type = 'button';
                    b.textContent = label;
                    b.style.minHeight = '44px';
                    b.onclick = async () => {
                        b.disabled = true;
                        try { await action(); } catch (error) { toastr.error(error.message); } finally { b.disabled = false; }
                    };
                    item.append(b);
                };
                if (['ready', 'claimed', 'conflict'].includes(row.state)) add('查看与复制', () => view(row));
                if (!active && row.id === pending()?.id && row.state === 'ready') add('按原预设领取', () => reconnect(true, true));
                if (['ready', 'claimed', 'conflict', 'failed'].includes(row.state) && active?.id !== row.id) add('移除副本', async () => {
                    if (!await Popup.show.confirm('移除这条任务副本？', '未写入聊天的内容将无法恢复。')) return;
                    await checked(await fetch(url(row), { method: 'DELETE', headers: getRequestHeaders() }));
                    if (pending()?.id === row.id) localStorage.removeItem(key());
                    controls();
                    await draw();
                });
                panel.append(item);
            }
        };
        try {
            await draw();
            await new Popup(panel, POPUP_TYPE.TEXT, '', { okButton: '关闭', leftAlign: true, allowVerticalScrolling: true }).show();
        } catch (error) { toastr.error(error.message); }
    };
    for (const event of [event_types.APP_READY, event_types.CHAT_CHANGED, event_types.CHATCOMPLETION_MODEL_CHANGED]) {
        eventSource.on(event, () => { if (!document.hidden) void reconnect(); });
    }
    document.addEventListener('visibilitychange', () => { if (!document.hidden) void reconnect(); });
    window.addEventListener('online', () => { void reconnect(); });
    window.addEventListener('storage', event => {
        if (event.key === key()) { wake?.(); controls(); }
    });
    controls();
}

export function finishVertexDelivery(data) {
    const job = data?.[delivery];
    if (!job) return;
    update(job, job.saved ? 'saved' : 'delivered');
    status(job.saved ? t`Reply saved in the original chat.` : t`Reply picked up. Saved copy available.`);
    controls();
}

export function cancelVertexJob() { if (active?.id) void stop(active); }
