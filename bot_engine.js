/* Движок ботов Quik: команды, ответы по ключевым словам, сценарии с кнопками.
   Работает только с данными, которые ему передали. Доступа к сессии, кодам и аккаунтам Quik нет. */
(function (global) {
  'use strict';

  function createBot(config) {
    const cfg = config || {};
    const commands = Object.assign({
      '/start': 'Привет! Напишите /help, чтобы увидеть команды.',
      '/help': 'Команды: /start, /help',
    }, cfg.commands || {});
    const rules = cfg.rules || [];
    const flows = cfg.flows || {};
    const states = new Map();          // userId -> { flow, step }
    const stats = { messages: 0, users: new Set() };

    // out(message) получает { userId, text, buttons: [{ text, next }] }
    function showStep(out, userId, flowName, stepId) {
      const flow = flows[flowName];
      const step = flow && flow.steps[stepId];
      if (!step) { states.delete(userId); return; }
      const buttons = (step.buttons || []).map(b => ({ text: String(b.text), next: String(b.next) }));
      out({ userId, text: step.text, buttons });
      if (buttons.length) states.set(userId, { flow: flowName, step: stepId });
      else states.delete(userId);
    }

    function handle(out, userId, text, callback) {
      stats.messages++;
      stats.users.add(userId);

      // Нажата кнопка внутри сценария
      if (callback != null && states.has(userId)) {
        showStep(out, userId, states.get(userId).flow, String(callback));
        return;
      }

      const lower = String(text || '').trim().toLowerCase();
      if (commands[lower] !== undefined) {
        out({ userId, text: commands[lower], buttons: [] });
        return;
      }

      for (const rule of rules) {
        const keys = rule.keywords || [];
        if (keys.some(k => lower.includes(String(k).toLowerCase()))) {
          if (rule.flow) {
            if (flows[rule.flow]) showStep(out, userId, rule.flow, flows[rule.flow].start);
          } else {
            out({ userId, text: rule.reply || '', buttons: [] });
          }
          return;
        }
      }
      out({ userId, text: 'Я не понял. Напишите /help.', buttons: [] });
    }

    return {
      handle,
      stats: () => ({ messages: stats.messages, uniqueUsers: stats.users.size }),
    };
  }

  global.BotEngine = { createBot };
})(window);
