//! Punto de entrada de `chambapp-desktop`.

// En Windows es una app gráfica: sin consola.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    chambapp_desktop::run();
}
