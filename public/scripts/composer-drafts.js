// Associate the edit with the chat that owned the input at the time of the edit,
// not whichever happens to be open when a timer fires.
export function installComposerDrafts(input, { eventSource, event_types, getCurrentUserHandle, power_user }) {
    const owner = () => {
        const c = window.SillyTavern?.getContext?.();
        if (!c?.chatId) return '';
        return 'linpeak.draft.v2.' + JSON.stringify([getCurrentUserHandle(), c.groupId || null,
            c.groupId ? null : c.characters[c.characterId]?.avatar, c.chatId, c.chatMetadata?.integrity || '']);
    };
    let current = '', timer, pending, restoring = false, first = true, warned = false;
    function failed() {
        if (!warned) toastr.warning('本机存储不可用，草稿暂时无法保存。');
        warned = true;
    }
    function flush() {
        clearTimeout(timer);
        if (pending === undefined || !current || !power_user.restore_user_input) return;
        try {
            if (pending) localStorage.setItem(current, pending);
            else localStorage.removeItem(current);
            pending = undefined;
            warned = false;
        } catch { failed(); }
    }
    function remember(text) {
        if (restoring || !power_user.restore_user_input || !current || current !== owner()) return;
        pending = text;
        clearTimeout(timer);
        if (!text) flush();
        else timer = setTimeout(flush, 240);
    }
    function switchChat() {
        const next = owner();
        if (next === current) return;
        flush();
        const hadChat = Boolean(current);
        current = next;
        pending = undefined;
        let text = '';
        if (current && power_user.restore_user_input) {
            try {
                text = localStorage.getItem(current) ?? '';
                // Old versions had one account-wide draft, without a destination.
                const legacy = getCurrentUserHandle() + '_userInput';
                if (first && localStorage.getItem(legacy)) {
                    toastr.info('发现旧版未归属的草稿。点按可导入当前空白输入框。', '旧版草稿', {
                        timeOut: 12000,
                        onclick: () => {
                            if (!current || input.value || !power_user.restore_user_input) return;
                            const old = localStorage.getItem(legacy);
                            if (!old) return;
                            input.value = old;
                            input.dispatchEvent(new Event('input', { bubbles: true }));
                            flush();
                            if (localStorage.getItem(current) === old) localStorage.removeItem(legacy);
                        },
                    });
                }
                first = false;
            } catch { failed(); }
        }
        if (!hadChat && input.value && !text) return;
        restoring = true;
        try {
            input.dispatchEvent(new Event('linpeak-chat-switch'));
            input.value = text;
            input.dispatchEvent(new Event('input', { bubbles: true }));
        } finally { restoring = false; }
    }
    input.addEventListener('input', () => remember(input.value));
    input.addEventListener('linpeak-draft', event => remember(event.detail));
    eventSource.on(event_types.CHAT_CHANGED, switchChat);
    eventSource.on(event_types.APP_READY, switchChat);
    document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); });
    window.addEventListener('pagehide', flush);
    input.addEventListener('blur', flush);
    document.getElementById('restore_user_input')?.addEventListener('input', event => {
        clearTimeout(timer);
        pending = undefined;
        if (event.target.checked) queueMicrotask(() => remember(input.value));
    });
    switchChat();
}
