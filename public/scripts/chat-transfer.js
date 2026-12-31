import { Popup, POPUP_TYPE } from './popup.js';
import { download, uuidv4 } from './utils.js';
import { importCharacterChat } from '../script.js';
import { importGroupChat } from './group-chats.js';

function add(parent, tag, text) {
    const node = document.createElement(tag);
    node.textContent = text;
    parent.append(node);
    return node;
}

function action(parent, text, handle) {
    const b = add(parent, 'button', text);
    b.type = 'button';
    b.className = 'menu_button';
    b.style.minHeight = '44px';
    b.onclick = async () => {
        if (b.disabled) return;
        b.disabled = true;
        try { await handle(); } catch (error) { toastr.error(String(error)); } finally { b.disabled = false; }
    };
}

// Import uses the same new-chat path as the chat manager. No settings,
// service accounts, script packages or connection profiles are bundled.
export async function transferChat() {
    const get = () => window.SillyTavern.getContext();
    const c = get();
    const avatar = c.characters[c.characterId]?.avatar;
    const panel = document.createElement('section');
    panel.className = 'linchat-replies';
    add(panel, 'h3', '聊天与草稿迁移');
    add(panel, 'p', '可在 LinChat 和 Termux 之间手动传递。聊天文件为明文，包含所选消息及工具记录，不含附件原件。请只导入可信文件。');
    const count = add(panel, 'select', '');
    count.className = 'text_pole';
    count.add(new Option('当前完整聊天', '0'));
    for (const n of [30, 100, 500]) count.add(new Option('最近 ' + n + ' 条', String(n)));
    const metadata = add(panel, 'label', '附带聊天元数据（变量、世界书绑定等）');
    metadata.className = 'checkbox_label';
    const toggle = add(metadata, 'input', '');
    toggle.type = 'checkbox';
    const guard = () => {
        const now = get();
        if (now.chatId !== c.chatId || now.groupId !== c.groupId || now.characterId !== c.characterId
            || document.body.dataset.generating === 'true' || now.streamingProcessor) {
            throw new Error('请在原聊天空闲时操作。');
        }
    };
    const composer = document.getElementById('send_textarea');
    action(panel, '导出聊天 JSONL', async () => {
        guard();
        if (!c.chat.length) throw new Error('当前没有消息。');
        let start = Math.max(0, c.chat.length - (Number(count.value) || c.chat.length));
        while (start > 0 && (c.chat[start]?.role === 'tool' || c.chat[start]?.tool_call_id)) start--;
        const rows = c.chat.slice(start);
        const header = { user_name: c.name1, character_name: c.name2, chat_metadata: toggle.checked ? { ...c.chatMetadata } : {} };
        for (const key of ['integrity', 'linpeak_revision', 'lastInContextMessageId']) delete header.chat_metadata[key];
        const lines = [JSON.stringify(header)];
        for (const row of rows) {
            const { tt_swipe_cold, ...message } = row;
            if (tt_swipe_cold && message.swipes?.includes(null)) throw new Error('部分候选尚未加载，请先读取完整聊天。');
            if (message.extra) {
                message.extra = { ...message.extra };
                for (const key of ['linchat_reply', 'linpeak_job', 'linpeak_autosaved']) delete message.extra[key];
            }
            lines.push(JSON.stringify(message));
        }
        await download(lines.join('\n'), 'Linpeak-chat-' + Date.now() + '.jsonl', 'application/jsonl');
    });
    action(panel, '导出当前草稿', async () => {
        guard();
        if (!composer.value) throw new Error('输入框为空。');
        await download(composer.value, 'Linpeak-draft-' + Date.now() + '.txt', 'text/plain');
    });
    const input = add(panel, 'input', '');
    input.hidden = true;
    input.type = 'file';
    input.accept = '.jsonl,.txt';
    action(panel, '导入为新聊天或空白框草稿', () => input.click());
    const popup = new Popup(panel, POPUP_TYPE.TEXT, '', { okButton: '关闭', leftAlign: true, allowVerticalScrolling: true });
    input.onchange = async () => {
        const file = input.files[0];
        input.value = '';
        if (!file) return;
        try {
            guard();
            if (/\.txt$/i.test(file.name)) {
                if (file.size > 1024 * 1024) throw new Error('草稿不能超过 1 MiB。');
                const text = await file.text();
                guard();
                if (composer.value) throw new Error('请先保存当前草稿并清空输入框。');
                composer.value = text;
                composer.dispatchEvent(new Event('input', { bubbles: true }));
                await popup.completeAffirmative();
                return;
            }
            if (!/\.jsonl$/i.test(file.name) || (!c.groupId && !avatar)) throw new Error('请打开目标角色或群聊，并选择 JSONL 文件。');
            if (!await Popup.show.confirm('导入到当前角色或群组？', '将另外创建聊天，不会替换当前对话。')) return;
            const text = await file.text();
            const split = text.indexOf('\n');
            const header = JSON.parse(text.slice(0, split));
            if (split < 0 || !header?.chat_metadata || typeof header.chat_metadata !== 'object' || Array.isArray(header.chat_metadata)) throw new Error('无效的聊天文件头。');
            header.chat_metadata.integrity = uuidv4();
            delete header.chat_metadata.linpeak_revision;
            guard();
            const form = new FormData();
            form.set('file_type', 'jsonl');
            form.set('avatar', new File([JSON.stringify(header), text.slice(split)], 'transfer-' + uuidv4() + '.jsonl'));
            form.set('user_name', c.name1);
            form.set('avatar_url', avatar || '');
            form.set('character_name', c.name2 || '');
            const imported = await (c.groupId ? importGroupChat : importCharacterChat)(form, { refresh: false });
            if (!imported.length) throw new Error('未导入聊天，请核对文件。');
            toastr.success('已另存为新聊天，可在聊天管理中打开。');
            await popup.completeAffirmative();
        } catch (error) { toastr.error(String(error)); }
    };
    await popup.show();
}
