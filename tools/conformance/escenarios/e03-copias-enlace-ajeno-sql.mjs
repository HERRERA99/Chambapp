import { base, ID } from '../lib/base.mjs';
import { filas, uuid } from '../lib/copia.mjs';

// `enlace ajeno` solo es alcanzable si en la base hay datos de OTRA cuenta (en la edición local
// solo existe el usuario fijo): se siembra por SQL un segundo usuario con un proyecto. FIXTURE SQL,
// por eso `requiere: ['sql']`. `finalizar` borra ese usuario (y en cascada sus datos).
const OTRO = '00000000-0000-4000-8000-0000000000bb';
const PROYECTO_AJENO = uuid(0xe301);

export default {
  nombre: 'e03-copias-enlace-ajeno-sql',
  categoria: 'e',
  descripcion: 'COPIA_INVALIDA «enlace ajeno» con un segundo usuario sembrado por SQL.',
  requiere: ['sql', 'importar'],
  semilla: () => base(),
  preparar: async (ctx) => {
    ctx.sql(`insert into auth.users(id, email, raw_user_meta_data) values ('${OTRO}', 'otro@chambapp.local', '{}') on conflict do nothing;
      insert into public.proyectos(id, usuario_id, nombre) values ('${PROYECTO_AJENO}', '${OTRO}', 'Ajeno');`);
    ctx.datos.base = await ctx.exportar();
  },
  peticiones: (ctx) => {
    const caso = (id, mutar) => (c) => {
      const datos = structuredClone(c.datos.base);
      mutar(datos);
      return {
        id,
        ...c.rpc(
          'chambapp_copia_importar',
          { p_datos: { generacion_esperada: c.generacion, datos } },
          { generacion: false, eco: true, cuerpoResumido: true },
        ),
      };
    };
    return [
      {
        id: 'exportar-no-incluye-lo-ajeno',
        ...ctx.rpc('chambapp_copia_exportar', {}, { generacion: false, canon: 'exportacion' }),
      },
      caso('enlace-nota-a-proyecto-ajeno', (d) =>
        d.tablas['public.nota_proyectos'].push(filas.notaProyecto(ID.n2, PROYECTO_AJENO)),
      ),
      caso('enlace-credencial-a-proyecto-ajeno', (d) => {
        d.tablas['public.bovedas'].push(filas.boveda(uuid(0xe302)));
        d.tablas['public.credenciales'].push(
          filas.credencial(uuid(0xe303), PROYECTO_AJENO, uuid(0xe302)),
        );
      }),
      { id: 'estado-despues', ...ctx.rpc('chambapp_copia_estado', {}, { generacion: false }) },
      { id: 'lectura-no-ve-lo-ajeno', ...ctx.get('proyectos', 'select=nombre&order=nombre,id') },
    ];
  },
  finalizar: (ctx) =>
    ctx.sql(
      `delete from public.proyectos where usuario_id = '${OTRO}'; delete from auth.users where id = '${OTRO}';`,
    ),
};
