// Ventana local de elección de puerto. Solo habla con los comandos propios de la app.
const invocar = (orden, args) => window.__TAURI_INTERNALS__.invoke(orden, args);

const campo = document.getElementById('puerto');
const error = document.getElementById('error');

invocar('datos_puerto').then((datos) => {
  document.getElementById('actual').textContent = String(datos.actual);
  document.getElementById('motivo').textContent = datos.motivo;
  campo.value = String(datos.sugerido);
  campo.focus();
  campo.select();
});

document.getElementById('formulario').addEventListener('submit', (evento) => {
  evento.preventDefault();
  error.textContent = '';
  invocar('elegir_puerto', { puerto: Number(campo.value) }).catch((e) => {
    error.textContent = String(e);
  });
});

document.getElementById('cancelar').addEventListener('click', () => {
  invocar('cancelar_puerto');
});
