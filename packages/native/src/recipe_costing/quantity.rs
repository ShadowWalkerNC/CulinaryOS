//! Reduced decimal ratios. Keep fractional cents through nested batches.
use super::{Bridges, Result};
use serde_json::Number;

#[derive(Clone, Copy, Debug, PartialEq)]
pub(super) struct Ratio(i128, i128);

fn gcd(mut a: i128, mut b: i128) -> i128 {
    while b != 0 {
        (a, b) = (b, a % b);
    }
    a
}

const LIMIT: &str = "cost or precision limit exceeded";

impl Ratio {
    pub(super) const ZERO: Self = Self(0, 1);
    pub(super) const ONE: Self = Self(1, 1);
    pub(super) fn int(n: i64) -> Result<Self> {
        if !(0..=9_007_199_254_740_991).contains(&n) {
            return Err("invalid integer");
        }
        Ok(Self(n.into(), 1))
    }
    fn new(n: i128, d: i128) -> Result<Self> {
        if d <= 0 || n < 0 {
            return Err("invalid ratio");
        }
        let g = gcd(n, d);
        Ok(Self(n / g, d / g))
    }
    pub(super) fn decimal(n: &Number) -> Result<Self> {
        let s = n.to_string();
        let (whole, frac) = s.split_once('.').unwrap_or((&s, ""));
        if whole.is_empty()
            || whole.len() > 10
            || frac.len() > 12
            || !whole
                .bytes()
                .chain(frac.bytes())
                .all(|c| c.is_ascii_digit())
        {
            return Err("invalid decimal");
        }
        Self::new(
            format!("{whole}{frac}").parse().map_err(|_| LIMIT)?,
            10i128.pow(frac.len() as u32),
        )
    }
    pub(super) fn positive(n: &Number) -> Result<Self> {
        let q = Self::decimal(n)?;
        if q == Self::ZERO {
            return Err("expected positive quantity");
        }
        Ok(q)
    }
    pub(super) fn fraction(n: &Number) -> Result<Self> {
        let q = Self::positive(n)?;
        if q.0 > q.1 {
            return Err("fraction above one");
        }
        Ok(q)
    }
    pub(super) fn add(self, b: Self) -> Result<Self> {
        let g = gcd(self.1, b.1);
        let x = self.0.checked_mul(b.1 / g).ok_or(LIMIT)?;
        let y = b.0.checked_mul(self.1 / g).ok_or(LIMIT)?;
        Self::new(
            x.checked_add(y).ok_or(LIMIT)?,
            (self.1 / g).checked_mul(b.1).ok_or(LIMIT)?,
        )
    }
    pub(super) fn mul(self, b: Self) -> Result<Self> {
        let g = gcd(self.0, b.1);
        let h = gcd(b.0, self.1);
        Self::new(
            (self.0 / g).checked_mul(b.0 / h).ok_or(LIMIT)?,
            (self.1 / h).checked_mul(b.1 / g).ok_or(LIMIT)?,
        )
    }
    pub(super) fn div(self, b: Self) -> Result<Self> {
        if b.0 == 0 {
            return Err("zero divisor");
        }
        self.mul(Self(b.1, b.0))
    }
    // Only converted physical measurements leave the engine as floating point.
    pub(super) fn amount(self) -> f64 {
        self.0 as f64 / self.1 as f64
    }
    pub(super) fn round(self) -> Result<i64> {
        let rem = self.0 % self.1;
        checked(self.0 / self.1 + i128::from(rem >= self.1 - rem))
    }
    pub(super) fn ceil(self) -> Result<i64> {
        checked(self.0 / self.1 + i128::from(self.0 % self.1 != 0))
    }
}

pub(super) fn checked(n: i128) -> Result<i64> {
    if !(-9_007_199_254_740_991..=9_007_199_254_740_991).contains(&n) {
        return Err(LIMIT);
    }
    Ok(n as i64)
}

#[derive(PartialEq, Clone, Copy)]
enum Dimension {
    Weight,
    Volume,
    Each,
}
use Dimension::*;

fn unit(s: &str) -> Result<(Dimension, Ratio)> {
    // Exact factors in trillionths of a gram, US millilitre or piece.
    let (dimension, n) = match s.trim().to_ascii_lowercase().as_str() {
        "g" => (Weight, 1_000_000_000_000),
        "kg" => (Weight, 1_000_000_000_000_000),
        "oz" => (Weight, 28_349_523_125_000),
        "lb" | "lbs" => (Weight, 453_592_370_000_000),
        "ml" => (Volume, 1_000_000_000_000),
        "l" => (Volume, 1_000_000_000_000_000),
        "fl oz" => (Volume, 29_573_529_562_500),
        "tsp" => (Volume, 4_928_921_593_750),
        "tbsp" => (Volume, 14_786_764_781_250),
        "cup" | "cups" => (Volume, 236_588_236_500_000),
        "qt" => (Volume, 946_352_946_000_000),
        "gal" => (Volume, 3_785_411_784_000_000),
        "each" | "ea" | "ct" | "pc" | "piece" | "set" => (Each, 1_000_000_000_000),
        _ => return Err("unknown unit"),
    };
    Ok((dimension, Ratio::new(n, 1_000_000_000_000)?))
}

pub(super) fn convert(q: Ratio, from: &str, to: &str, b: &Bridges) -> Result<Ratio> {
    let (src, factor) = unit(from)?;
    let (dst, scale) = unit(to)?;
    let value = q.mul(factor)?;
    let (bridge, inverse) = match (src, dst) {
        (Volume, Weight) => (b.density_g_per_ml.as_ref(), false),
        (Weight, Volume) => (b.density_g_per_ml.as_ref(), true),
        (Each, Weight) => (b.grams_per_each.as_ref(), false),
        (Weight, Each) => (b.grams_per_each.as_ref(), true),
        (Each, Volume) => (b.ml_per_each.as_ref(), false),
        (Volume, Each) => (b.ml_per_each.as_ref(), true),
        _ => return value.div(scale),
    };
    let ratio = Ratio::positive(bridge.ok_or("missing dimension bridge")?)?;
    if inverse {
        value.div(ratio)?
    } else {
        value.mul(ratio)?
    }
    .div(scale)
}
