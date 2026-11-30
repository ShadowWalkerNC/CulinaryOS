fn main() {
    println!("cargo:rerun-if-env-changed=CULINARYOS_GIT_SHA");
    println!("cargo:rerun-if-env-changed=CULINARYOS_VERSION");
}
