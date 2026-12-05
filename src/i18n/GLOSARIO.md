# Glosario de traducción

El texto en español es la clave: `tx('Guardar')`. Los catálogos de `locales/` traducen esas
claves. Para que la interfaz use siempre la misma palabra, estos son los términos fijados.

| Español                 | English               | Català                        | Galego                     | Euskara                      | Français                      | 中文                |
| ----------------------- | --------------------- | ----------------------------- | -------------------------- | ---------------------------- | ----------------------------- | ------------------- |
| fichaje                 | clock record          | fitxatge                      | fichaxe                    | fitxaketa                    | pointage                      | 打卡记录            |
| fichar entrada / salida | clock in / out        | fitxar l'entrada / la sortida | fichar a entrada / a saída | sarrera / irteera fitxatu    | pointer l'arrivée / le départ | 上班打卡 / 下班打卡 |
| parte (de horas)        | time entry            | registre d'hores              | parte de horas             | ordu-erregistroa             | saisie de temps               | 工时记录            |
| imputar                 | log (time)            | imputar                       | imputar                    | imputatu                     | imputer                       | 登记工时            |
| jornada                 | workday               | jornada                       | xornada                    | lanaldia                     | journée de travail            | 工作日              |
| descanso                | break                 | pausa                         | descanso                   | atsedenaldia                 | pause                         | 休息                |
| tarea                   | task                  | tasca                         | tarefa                     | zeregina                     | tâche                         | 任务                |
| proyecto                | project               | projecte                      | proxecto                   | proiektua                    | projet                        | 项目                |
| nota                    | note                  | nota                          | nota                       | oharra                       | note                          | 笔记                |
| semana enviada          | week submitted        | setmana enviada               | semana enviada             | bidalitako astea             | semaine envoyée               | 已提交的周          |
| bóveda                  | vault                 | caixa forta                   | caixa forte                | kutxa gotorra                | coffre-fort                   | 保险库              |
| clave maestra           | master password       | contrasenya mestra            | contrasinal mestre         | pasahitz nagusia             | mot de passe maître           | 主密码              |
| vacaciones              | holidays              | vacances                      | vacacións                  | oporrak                      | congés                        | 休假                |
| asuntos propios         | personal days         | dies d'assumptes propis       | días de asuntos propios    | norberaren gaietarako egunak | jours personnels              | 事假                |
| festivo                 | public holiday        | festiu                        | festivo                    | jaieguna                     | jour férié                    | 节假日              |
| panel                   | dashboard             | tauler                        | panel                      | panela                       | tableau de bord               | 仪表板              |
| ajustes                 | settings              | configuració                  | axustes                    | ezarpenak                    | paramètres                    | 设置                |
| recordatorio            | reminder              | recordatori                   | lembrete                   | oroigarria                   | rappel                        | 提醒                |
| extensión               | extension             | extensió                      | extensión                  | luzapena                     | extension                     | 扩展程序            |
| edición local / nube    | local / cloud edition | edició local / al núvol       | edición local / na nube    | edizio lokala / hodeikoa     | édition locale / cloud        | 本地版 / 云端版     |

Sin traducir: Chambapp, Odoo, Hera, Supabase, Copilot, MCP, Docker, nombres de teclas.

## Reglas

- Los huecos `{{0}}`, `{{name}}` se copian tal cual; el orden dentro de la frase puede cambiar.
- `cccc d 'de' LLLL` y `d LLL yyyy 'a las' HH:mm` son patrones de Luxon: se traducen solo
  los textos entre comillas simples y se mantienen los símbolos (`cccc`, `d`, `LLLL`…).
- Tuteo en catalán, gallego y euskera como en español; en francés, vouvoiement.
- Chino simplificado; sin espacios entre caracteres chinos y cifras salvo antes de unidades
  latinas (`5 h`).
- Comprueba con `npm run i18n:check` (claves, huecos y textos vacíos).
