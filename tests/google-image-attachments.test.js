import fs from 'node:fs';
import vm from 'node:vm';
import { expect, jest, test } from '@jest/globals';
import { getGoogleProtectedMediaTypes, preserveMediaParts } from '../public/scripts/media-preservation.js';
import * as geminiModels from '../public/scripts/gemini-models.js';

jest.unstable_mockModule('../src/util.js', () => ({
    getConfigValue: (_key, fallback) => fallback,
    tryParse: value => { try { return JSON.parse(value); } catch { return undefined; } },
}));
const { convertGooglePrompt, postProcessPrompt, PROMPT_PROCESSING_TYPE } = await import('../src/prompt-converters.js');
const source = fs.readFileSync(new URL('../public/scripts/openai.js', import.meta.url), 'utf8');
const attachmentSource = fs.readFileSync(new URL('../public/scripts/chats.js', import.meta.url), 'utf8');

function fixture(sourceName = 'vertexai') {
    const settings = { chat_completion_source: sourceName, vertexai_model: 'gemini-4-argon', google_model: 'gemini-4-argon', media_inlining: true };
    const context = vm.createContext({ ...geminiModels, main_api: 'openai', oai_settings: settings,
        chat_completion_sources: { VERTEXAI: 'vertexai', MAKERSUITE: 'makersuite' } });
    vm.runInContext(source.match(/^export function is(?:Image|Video|Audio)InliningSupported\([^]*?^}/gm).join('\n').replace(/^export /gm, ''), context);
    return { settings, context };
}

for (const sourceName of ['vertexai', 'makersuite']) test(`Argon images require the explicit media setting on ${sourceName}`, () => {
    const { settings, context } = fixture(sourceName);
    expect(context.isImageInliningSupported()).toBe(true);
    settings.media_inlining = false;
    expect(context.isImageInliningSupported()).toBe(false);
    settings.media_inlining = true;
    context.main_api = 'textgenerationwebui';
    expect(context.isImageInliningSupported()).toBe(false);
});

const nativeMediaModels = ['gemini-4-argon', 'gemini-4-carbon', 'gemini-4-hydrogen', 'gemini-4-neon', 'gemini-helium', 'gemini-3.8-flash'];

for (const sourceName of ['vertexai', 'makersuite']) {
    test(`Nano Banana 3 on ${sourceName} accepts images and video but no audio`, () => {
        const { settings, context } = fixture(sourceName);
        settings.google_model = settings.vertexai_model = 'gemini-nano-banana-3';
        expect([context.isImageInliningSupported(), context.isVideoInliningSupported(), context.isAudioInliningSupported()]).toEqual([true, true, false]);
        expect(getGoogleProtectedMediaTypes(settings.google_model)).toEqual(['image_url', 'video_url']);
    });

    for (const model of nativeMediaModels) test(`${model} enables image, audio and video on ${sourceName} only with inline media`, () => {
        const { settings, context } = fixture(sourceName);
        settings.google_model = settings.vertexai_model = model;
        const capabilities = () => [context.isImageInliningSupported(), context.isAudioInliningSupported(), context.isVideoInliningSupported()];
        expect(capabilities()).toEqual([true, true, true]);
        settings.media_inlining = false;
        expect(capabilities()).toEqual([false, false, false]);
        settings.media_inlining = true;
        settings.google_model = settings.vertexai_model = 'gemini-4-carbon-unknown';
        expect(capabilities()).toEqual([false, false, false]);
    });
}

for (const model of nativeMediaModels) test(`${model} image, audio and video survive a text-only preset and become Google inlineData`, async () => {
    const attachments = [
        ['image', 'image/png'],
        ['audio', 'audio/wav'],
        ['video', 'video/mp4'],
    ].map(([type, mimeType]) => ({ type: `${type}_url`, [`${type}_url`]: { url: `data:${mimeType};base64,c3ludGhldGlj` } }));
    const messages = [{ role: 'user', content: [{ type: 'text', text: 'question\n' }, ...attachments] }];
    await preserveMediaParts(() => messages, async () => {
        messages[0].content = JSON.stringify({ history: messages[0].content.filter(part => part.type === 'text').map(part => part.text).join('\n') });
    }, getGoogleProtectedMediaTypes(model));
    const names = { charName: '', userName: '', startsWithGroupName: () => false };
    const merged = postProcessPrompt(messages, PROMPT_PROCESSING_TYPE.MERGE_TOOLS, names);
    const body = convertGooglePrompt(merged, model, false, names);
    expect(body.contents.flatMap(content => content.parts).filter(part => part.inlineData)).toEqual(
        ['image/png', 'audio/wav', 'video/mp4'].map(mimeType => ({ inlineData: { mimeType, data: 'c3ludGhldGlj' } })),
    );
});

test('existing supported models remain supported without enabling arbitrary future models', () => {
    const { settings, context } = fixture();
    settings.vertexai_model = 'gemini-3-pro';
    expect(context.isImageInliningSupported()).toBe(true);
    settings.vertexai_model = 'gemini-4-unknown';
    expect(context.isImageInliningSupported()).toBe(false);
});

test('a stored image reaches Google inlineData through the actual message and merge_tools converters', async () => {
    const bytes = Buffer.from('synthetic-image-bytes');
    const dataUrl = 'data:image/png;base64,' + bytes.toString('base64');
    const fetch = jest.fn(async () => ({ ok: true, blob: async () => bytes }));
    const context = vm.createContext({ fetch, getBase64Async: async value => 'data:image/png;base64,' + value.toString('base64'),
        isDataURL: value => value.startsWith('data:'), oai_settings: { inline_image_quality: 'auto' } });
    const methods = ['ensureContentIsArray', 'addImage'].map(name => source.match(new RegExp(`^    (?:async )?${name}\\([^]*?^    }`, 'm'))[0]).join('\n');
    vm.runInContext(`class Message { content = 'synthetic question'; tokens = 0; async compressImage(value) { return value; } async getImageTokenCost() { return 1; } ${methods} }; globalThis.message = new Message();`, context);
    await context.message.addImage('/synthetic-stored-image.png');
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(context.message.content[1].image_url.url).toBe(dataUrl);
    const names = { charName: '', userName: '', startsWithGroupName: () => false };
    const messages = [{ role: 'user', content: context.message.content }];
    await preserveMediaParts(() => messages, async () => {
        messages[0].content = JSON.stringify({ history: messages[0].content.filter(part => part.type === 'text').map(part => part.text).join('\n') });
    });
    const body = convertGooglePrompt(postProcessPrompt(messages, PROMPT_PROCESSING_TYPE.MERGE_TOOLS, names), 'gemini-4-argon', false, names);
    expect(body.contents[0].parts).toContainEqual({ inlineData: { mimeType: 'image/png', data: bytes.toString('base64') } });
});

for (const newline of ['\n', '\r\n', '\n\n\n']) test(`merge_tools preserves a preset image beside ${JSON.stringify(newline)}`, async () => {
    const data = Buffer.from('synthetic-image-bytes').toString('base64');
    const image = { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${data}` } };
    const messages = [{ role: 'user', content: 'synthetic question' },
        { role: 'assistant', content: [{ type: 'text', text: `before${newline}` }, image, { type: 'text', text: `${newline}after` }] }];
    const names = { charName: '', userName: '', startsWithGroupName: () => false };
    const merged = postProcessPrompt(messages, PROMPT_PROCESSING_TYPE.MERGE_TOOLS, names);
    expect(merged[1].content).toEqual([{ type: 'text', text: `before${newline}` }, image, { type: 'text', text: `${newline}after` }]);
    const body = convertGooglePrompt(merged, 'gemini-4-argon', false, names);
    expect(body.contents.flatMap(content => content.parts).filter(part => part.inlineData)).toEqual([
        { inlineData: { mimeType: 'image/jpeg', data } },
    ]);
});

for (const mode of ['merge', 'merge_tools', 'semi', 'semi_tools', 'strict', 'strict_tools', 'single']) test(`${mode} preserves consecutive media, whitespace and their order`, () => {
    const media = ['image', 'video', 'audio', 'image'].map(type => ({ type: `${type}_url`, [`${type}_url`]: { url: `data:${type}/synthetic;base64,c3ludGhldGlj` } }));
    const names = { charName: '', userName: '', startsWithGroupName: () => false };
    const messages = [{ role: 'user', content: [{ type: 'text', text: 'before\n' }, ...media.slice(0, 2)] },
        { role: 'user', content: [...media.slice(2), { type: 'text', text: '\nafter' }] }];
    const merged = postProcessPrompt(messages, mode, names);
    expect(merged).toHaveLength(1);
    expect(merged[0].content).toEqual([{ type: 'text', text: 'before\n' }, ...media, { type: 'text', text: '\nafter' }]);
});

for (const enabled of [true, false]) test(`an unsupported image attachment warns once per batch and preserves settings (enabled=${enabled})`, () => {
    // Execute the upload preflight up to the first conversion/upload, using real source.
    const fn = attachmentSource.match(/^export async function populateFileAttachment\([^]*?^}/m)[0];
    const preflight = fn.slice(fn.indexOf('        if (main_api === \'openai\''), fn.indexOf('        if (nativePdf)'));
    const warning = jest.fn();
    const settings = { media_inlining: enabled };
    const context = vm.createContext({ main_api: 'openai', oai_settings: settings,
        fileInput: { files: [{ type: 'image/png' }, { type: 'image/jpeg' }] },
        isImageInliningSupported: () => false, toastr: { warning }, t: strings => strings[0] });
    vm.runInContext(preflight, context);
    expect(warning).toHaveBeenCalledTimes(1);
    expect(warning.mock.calls[0][0]).toContain(enabled ? 'does not support' : 'Enable Send inline media');
    expect(settings.media_inlining).toBe(enabled);
});
