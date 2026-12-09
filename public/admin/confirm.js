export function confirmAction({ title, message, confirmLabel = 'Confirm', danger = false, requiredText = '' }) {
  return new Promise(resolve => {
    const opener = document.activeElement;
    const dialog = document.createElement('dialog'); dialog.className = 'admin-confirm';
    const form = document.createElement('form'); form.method = 'dialog';
    const heading = document.createElement('h2'); heading.id = `confirm-${crypto.randomUUID()}`; heading.textContent = title;
    dialog.setAttribute('aria-labelledby', heading.id);
    const body = document.createElement('p'); body.textContent = message; form.append(heading, body);
    let input;
    if (requiredText) {
      const label = document.createElement('label'); label.textContent = `Type ${requiredText} to confirm`;
      input = document.createElement('input'); input.autocomplete = 'off'; input.spellcheck = false; input.required = true;
      label.append(input); form.append(label);
    }
    const actions = document.createElement('div'); actions.className = 'actions';
    const cancel = document.createElement('button'); cancel.type = 'button'; cancel.className = 'secondary'; cancel.textContent = 'Cancel';
    const confirm = document.createElement('button'); confirm.type = 'submit'; confirm.className = danger ? 'danger' : ''; confirm.textContent = confirmLabel;
    actions.append(cancel, confirm); form.append(actions); dialog.append(form); document.body.append(dialog);
    let accepted = false;
    const finish = value => { accepted = value; dialog.close(); };
    cancel.addEventListener('click', () => finish(false));
    form.addEventListener('submit', event => {
      event.preventDefault();
      if (input && input.value !== requiredText) { input.setCustomValidity(`Enter ${requiredText} exactly to confirm.`); input.reportValidity(); return; }
      finish(true);
    });
    input?.addEventListener('input', () => input.setCustomValidity(''));
    dialog.addEventListener('keydown', event => {
      if (event.key !== 'Tab') return;
      const first = input || cancel;
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); confirm.focus(); }
      else if (!event.shiftKey && document.activeElement === confirm) { event.preventDefault(); first.focus(); }
    });
    dialog.addEventListener('close', () => { dialog.remove(); document.documentElement.classList.remove('admin-modal-open'); opener?.focus({ preventScroll: true }); resolve(accepted); }, { once: true });
    document.documentElement.classList.add('admin-modal-open'); dialog.showModal(); (input || cancel).focus();
  });
}
