/**
 * Pide un texto (p. ej. el mote de un Pokémon) con un campo HTML encima del juego, porque el lienzo no tiene
 * campos de texto. Mientras está abierto, las teclas van al campo y no al juego.
 */
export function askText(scene: Phaser.Scene, title: string, value: string, max = 12, placeholder = ''): Promise<string | null> {
  return new Promise((resolve) => {
    const kb = scene.input.keyboard;
    if (kb) kb.enabled = false;
    const wrap = document.createElement('div');
    wrap.className = 'asktext';
    const form = document.createElement('form');
    const p = document.createElement('p');
    p.textContent = title;
    const input = document.createElement('input');
    input.value = value; input.maxLength = max; input.placeholder = placeholder; input.spellcheck = false; input.autocomplete = 'off';
    const row = document.createElement('div');
    const ok = document.createElement('button'); ok.type = 'submit'; ok.textContent = 'Aceptar';
    const no = document.createElement('button'); no.type = 'button'; no.textContent = 'Cancelar';
    row.append(ok, no);
    form.append(p, input, row);
    wrap.append(form);
    (document.getElementById('game') ?? document.body).append(wrap);
    setTimeout(() => { input.focus(); input.select(); }, 30);
    let closed = false;
    const done = (v: string | null) => {
      if (closed) return;
      closed = true;
      wrap.remove();
      // Un instante después, para que la tecla que cierra no la reciba también el juego.
      setTimeout(() => { if (kb) { kb.enabled = true; kb.resetKeys?.(); } resolve(v); }, 120);
    };
    form.onsubmit = (e) => { e.preventDefault(); done(input.value); };
    no.onclick = () => done(null);
    for (const el of [input, ok, no] as HTMLElement[]) {
      el.addEventListener('keydown', (e) => {
        e.stopPropagation();
        if (e.key === 'Escape') { e.preventDefault(); done(null); }
      });
      el.addEventListener('keyup', (e) => e.stopPropagation());
    }
  });
}
