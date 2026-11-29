use subtle::ConstantTimeEq;

fn derive(pin: &str, salt: &str) -> Option<[u8; 32]> {
    let mut output = [0; 32];
    let params = scrypt::Params::new(14, 8, 1, output.len()).ok()?;
    scrypt::scrypt(pin.as_bytes(), salt.as_bytes(), &params, &mut output).ok()?;
    Some(output)
}

pub(crate) fn create(pin: &str) -> Option<String> {
    let mut salt = [0; 16];
    getrandom::fill(&mut salt).ok()?;
    let salt = hex::encode(salt);
    Some(format!("{salt}:{}", hex::encode(derive(pin, &salt)?)))
}

pub(crate) fn verify(pin: &str, stored: &str) -> bool {
    let Some((salt, hash)) = stored.split_once(':') else {
        return false;
    };
    let mut expected = [0; 32];
    if salt.len() != 32
        || !salt.bytes().all(|b| b.is_ascii_hexdigit())
        || hex::decode_to_slice(hash, &mut expected).is_err()
    {
        return false;
    }
    derive(pin, salt).is_some_and(|output| bool::from(output.ct_eq(&expected)))
}
