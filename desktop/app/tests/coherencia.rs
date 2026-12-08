//! La versión de `tauri.conf.json` debe ser la del `package.json` raíz y la ventana principal no
//! debe tener capability estática (sin IPC expuesto a la página).

const CONF: &str = include_str!("../tauri.conf.json");
const PACKAGE: &str = include_str!("../../../package.json");

fn version(texto: &str) -> String {
    let v: serde_json::Value = serde_json::from_str(texto).unwrap();
    v["version"].as_str().unwrap().to_owned()
}

#[test]
fn la_version_coincide_con_package_json() {
    assert_eq!(version(CONF), version(PACKAGE));
}

#[test]
fn el_identificador_es_el_acordado() {
    let v: serde_json::Value = serde_json::from_str(CONF).unwrap();
    assert_eq!(v["identifier"], "io.github.herrera99.chambapp");
    assert_eq!(v["productName"], "Chambapp");
}

#[test]
fn ninguna_capability_estatica_toca_la_ventana_principal() {
    let carpeta = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("capabilities");
    for entrada in std::fs::read_dir(carpeta).unwrap() {
        let texto = std::fs::read_to_string(entrada.unwrap().path()).unwrap();
        let v: serde_json::Value = serde_json::from_str(&texto).unwrap();
        let ventanas = v["windows"].as_array().unwrap();
        assert!(ventanas.iter().all(|w| w != "main" && w != "*"), "{texto}");
        assert!(v.get("remote").is_none(), "{texto}");
    }
}
