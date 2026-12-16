// Oculta la consola en Windows en las versiones publicadas.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    pokemon_mint_lib::run()
}
