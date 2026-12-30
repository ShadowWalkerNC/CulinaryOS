//! Stateless preview. IDs resolve only within the submitted book.
mod http;
mod quantity;
#[cfg(test)]
mod tests;
pub(crate) use http::router;
use quantity::{checked, convert, Ratio};
use serde::{Deserialize, Serialize};
use serde_json::{json, Number, Value};
use std::collections::{HashMap, HashSet};
type Result<T> = std::result::Result<T, &'static str>;

#[derive(Default, Deserialize, Clone)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Bridges {
    density_g_per_ml: Option<Number>,
    grams_per_each: Option<Number>,
    ml_per_each: Option<Number>,
}
impl Bridges {
    fn validate(&self) -> Result<()> {
        for v in [
            &self.density_g_per_ml,
            &self.grams_per_each,
            &self.ml_per_each,
        ]
        .into_iter()
        .flatten()
        {
            Ratio::positive(v)?;
        }
        Ok(())
    }
    fn overlay(&self, line: &Self) -> Self {
        Self {
            density_g_per_ml: line
                .density_g_per_ml
                .clone()
                .or_else(|| self.density_g_per_ml.clone()),
            grams_per_each: line
                .grams_per_each
                .clone()
                .or_else(|| self.grams_per_each.clone()),
            ml_per_each: line
                .ml_per_each
                .clone()
                .or_else(|| self.ml_per_each.clone()),
        }
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Conversion {
    #[serde(rename = "schemaVersion")]
    schema_version: u8,
    amount: Number,
    from_unit: String,
    to_unit: String,
    density_g_per_ml: Option<Number>,
    grams_per_each: Option<Number>,
    ml_per_each: Option<Number>,
}
fn conversion(c: Conversion) -> Result<Value> {
    if c.schema_version != 1 {
        return Err("unsupported version");
    }
    let bridges = Bridges {
        density_g_per_ml: c.density_g_per_ml,
        grams_per_each: c.grams_per_each,
        ml_per_each: c.ml_per_each,
    };
    bridges.validate()?;
    let q = convert(
        Ratio::decimal(&c.amount)?,
        &c.from_unit,
        &c.to_unit,
        &bridges,
    )?;
    Ok(
        json!({"amount":c.amount,"from_unit":c.from_unit,"to_unit":c.to_unit,"converted_amount":q.amount()}),
    )
}

#[derive(Deserialize, Serialize, Clone, Copy, Ord, PartialOrd, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
enum Provenance {
    Proposed,
    Observed,
    Verified,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Pack {
    id: String,
    ingredient_id: String,
    selected: bool,
    price_cents: Option<i64>,
    quantity: Option<Number>,
    unit: String,
    yield_decimal: Option<Number>,
    provenance: Provenance,
    #[serde(default)]
    bridges: Bridges,
}
#[derive(Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
enum Kind {
    Ingredient,
    Component,
    Packaging,
    Nonpurchase,
    Marker,
}
#[derive(Deserialize)]
enum Basis {
    AP,
    EP,
    #[serde(rename = "as-served")]
    AsServed,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Line {
    key: String,
    kind: Kind,
    ref_id: Option<String>,
    quantity: Option<Number>,
    unit: String,
    basis: Option<Basis>,
    #[serde(default)]
    optional: bool,
    #[serde(default)]
    bridges: Bridges,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Output {
    quantity: Option<Number>,
    unit: String,
    provenance: Provenance,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Recipe {
    id: String,
    lines: Vec<Line>,
    output: Option<Output>,
    provenance: Provenance,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Book {
    packs: Vec<Pack>,
    recipes: Vec<Recipe>,
    #[serde(default)]
    decisions: HashMap<String, bool>,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Serving {
    quantity: Number,
    unit: String,
    #[serde(default)]
    bridges: Bridges,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Preview {
    schema_version: u8,
    book: Book,
    recipe_id: String,
    serving: Serving,
    target_bps: Option<i64>,
    scenario: Option<Scenario>,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Scenario {
    fixed_per_day_cents: Option<i64>,
    fee_bps: Option<i64>,
    volume: Option<i64>,
    profit_per_day_cents: Option<i64>,
    menu_price_cents: Option<i64>,
}

fn id(s: &str) -> Result<()> {
    if s.is_empty()
        || s.len() > 80
        || !s
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || b"-_.".contains(&c))
    {
        return Err("invalid reference");
    }
    Ok(())
}
fn measure(n: Option<&Number>, unit: &str) -> Result<Option<Ratio>> {
    if !unit.is_empty() || n.is_some() {
        convert(Ratio::ONE, unit, unit, &Bridges::default())?;
    }
    n.map(Ratio::positive).transpose()
}

struct Batch<'a> {
    lines: Vec<Value>,
    food: Option<Ratio>,
    packaging: Option<Ratio>,
    output: Option<(Ratio, &'a str)>,
    provenance: Provenance,
    issues: Vec<String>,
}
fn scale(value: Option<Ratio>, factor: Option<Ratio>) -> Result<Option<Ratio>> {
    value.zip(factor).map(|(a, b)| a.mul(b)).transpose()
}
fn plus(a: Option<Ratio>, b: Option<Ratio>) -> Result<Option<Ratio>> {
    a.zip(b).map(|(a, b)| a.add(b)).transpose()
}
fn cents(a: Option<Ratio>) -> Result<Option<i64>> {
    a.map(Ratio::round).transpose()
}

impl Pack {
    fn missing_inputs(&self, line: &Line) -> String {
        let mut fields = Vec::new();
        if self.price_cents.is_none() {
            fields.push("pack price");
        }
        if self.quantity.is_none() {
            fields.push("pack quantity");
        }
        if self.unit.is_empty() {
            fields.push("pack unit");
        }
        if line.quantity.is_none() {
            fields.push("line quantity");
        }
        match line.basis {
            None => fields.push("AP/EP basis"),
            Some(Basis::EP | Basis::AsServed) if self.yield_decimal.is_none() => {
                fields.push("usable yield")
            }
            _ => {}
        }
        format!("{} missing {}", self.ingredient_id, fields.join(", "))
    }

    fn cost(&self, line: &Line) -> Result<Option<Ratio>> {
        let (Some(q), Some(price), Some(size)) = (
            line.quantity.as_ref(),
            self.price_cents,
            self.quantity.as_ref(),
        ) else {
            return Ok(None);
        };
        if self.unit.is_empty() {
            return Ok(None);
        }
        let used = convert(
            Ratio::positive(q)?,
            &line.unit,
            &self.unit,
            &self.bridges.overlay(&line.bridges),
        )?;
        let usable = match (&line.basis, &self.yield_decimal) {
            (Some(Basis::AP), _) => Ratio::ONE,
            (Some(_), Some(yield_decimal)) => Ratio::fraction(yield_decimal)?,
            _ => return Ok(None),
        };
        Ok(Some(
            Ratio::int(price)?
                .mul(used)?
                .div(Ratio::positive(size)?)?
                .div(usable)?,
        ))
    }
}
impl<'a> Batch<'a> {
    fn factor(&self, q: Option<&Number>, unit: &str, bridges: &Bridges) -> Result<Option<Ratio>> {
        let Some(((size, to), q)) = self.output.zip(q) else {
            return Ok(None);
        };
        Ok(Some(
            convert(Ratio::positive(q)?, unit, to, bridges)?.div(size)?,
        ))
    }

    fn build(
        r: &'a Recipe,
        book: &Book,
        packs: &HashMap<&str, &Pack>,
        done: &HashMap<&str, Batch<'a>>,
    ) -> Result<Self> {
        let mut out = Self {
            lines: vec![],
            food: Some(Ratio::ZERO),
            packaging: Some(Ratio::ZERO),
            output: None,
            provenance: r.provenance,
            issues: vec![],
        };
        if let Some(o) = &r.output {
            out.output = measure(o.quantity.as_ref(), &o.unit)?.map(|n| (n, o.unit.as_str()));
            out.provenance = out.provenance.min(o.provenance);
        }
        if out.output.is_none() {
            out.issues.push("missing batch output".into())
        }
        let mut has_cost_line = false;
        for l in &r.lines {
            if matches!(l.kind, Kind::Marker | Kind::Nonpurchase) {
                continue;
            }
            has_cost_line = true;
            let choice = if l.optional {
                book.decisions.get(&format!("{}:{}", r.id, l.key)).copied()
            } else {
                Some(true)
            };
            if choice == Some(false) {
                continue;
            }
            let key = l.ref_id.as_deref().ok_or("missing reference")?;
            let mut offer = None;
            let mut food = Some(Ratio::ZERO);
            let mut packaging = Some(Ratio::ZERO);
            if l.kind == Kind::Component {
                let child = done.get(key).ok_or("unknown component")?;
                out.provenance = out.provenance.min(child.provenance);
                // An unpriced draft can still expose independent batches. Never
                // scale either child subtotal across an unmeasured dimension.
                let factor = match child.factor(l.quantity.as_ref(), &l.unit, &l.bridges) {
                    Err("missing dimension bridge")
                        if child.food.is_none() || child.packaging.is_none() =>
                    {
                        out.issues
                            .push(format!("{}: missing dimension bridge", l.key));
                        None
                    }
                    value => value?,
                }
                .filter(|_| choice.is_some());
                food = scale(child.food, factor)?;
                packaging = scale(child.packaging, factor)?;
            } else {
                let cost = if let Some(p) = packs.get(key) {
                    offer = Some(*p);
                    out.provenance = out.provenance.min(p.provenance);
                    p.cost(l)?.filter(|_| choice.is_some())
                } else {
                    None
                };
                if l.kind == Kind::Packaging {
                    packaging = cost
                } else {
                    food = cost
                }
            }
            if food.is_none() || packaging.is_none() {
                let reason = if choice.is_none() {
                    "missing decision".to_owned()
                } else if l.kind == Kind::Component {
                    format!("incomplete component {key}")
                } else if let Some(pack) = offer {
                    pack.missing_inputs(l)
                } else {
                    format!("missing selected pack for {key}")
                };
                out.issues.push(format!("{}: {reason}", l.key));
            }
            // Keep line prices for audit, but never sum rounded line values.
            out.lines.push(json!({
                "key": l.key, "refId": key,
                "packId": offer.map(|p| &p.id),
                "packPriceCents": offer.and_then(|p| p.price_cents),
                "foodCents": cents(food)?, "packagingCents": cents(packaging)?
            }));
            out.food = plus(out.food, food)?;
            out.packaging = plus(out.packaging, packaging)?;
        }
        if !has_cost_line {
            return Err("no cost lines");
        }
        Ok(out)
    }
}

fn graph(book: &Book) -> Result<HashMap<&str, Batch<'_>>> {
    if book.packs.len() > 128
        || book.recipes.is_empty()
        || book.recipes.len() > 48
        || book.recipes.iter().map(|r| r.lines.len()).sum::<usize>() > 512
    {
        return Err("book size limit");
    }
    let mut ids = HashSet::new();
    let mut packs = HashMap::new();
    for p in &book.packs {
        id(&p.id)?;
        id(&p.ingredient_id)?;
        measure(p.quantity.as_ref(), &p.unit)?;
        p.price_cents.map(Ratio::int).transpose()?;
        p.yield_decimal.as_ref().map(Ratio::fraction).transpose()?;
        p.bridges.validate()?;
        if !ids.insert(&p.id) || p.selected && packs.insert(p.ingredient_id.as_str(), p).is_some() {
            return Err("duplicate pack or selected offer");
        }
    }
    let mut recipes = HashSet::new();
    let mut choices = HashSet::new();
    for r in &book.recipes {
        id(&r.id)?;
        if !recipes.insert(&r.id) {
            return Err("duplicate recipe");
        }
        let mut keys = HashSet::new();
        for l in &r.lines {
            id(&l.key)?;
            if !keys.insert(&l.key) {
                return Err("duplicate line");
            }
            if l.optional {
                choices.insert(format!("{}:{}", r.id, l.key));
            }
            if !matches!(l.kind, Kind::Marker | Kind::Nonpurchase) {
                id(l.ref_id.as_deref().ok_or("missing reference")?)?;
                measure(l.quantity.as_ref(), &l.unit)?;
                l.bridges.validate()?;
            }
        }
    }
    if book.decisions.keys().any(|k| !choices.contains(k)) {
        return Err("unknown decision");
    }
    // Topological passes avoid recursion and exponential child issue expansion.
    let mut done = HashMap::new();
    while done.len() < book.recipes.len() {
        let before = done.len();
        for r in &book.recipes {
            if done.contains_key(r.id.as_str())
                || r.lines.iter().any(|l| {
                    l.kind == Kind::Component
                        && !done.contains_key(l.ref_id.as_deref().unwrap_or(""))
                })
            {
                continue;
            }
            let batch = Batch::build(r, book, &packs, &done)?;
            done.insert(r.id.as_str(), batch);
        }
        if done.len() == before {
            return Err("cycle or unknown component");
        }
    }
    Ok(done)
}

fn preview(p: Preview) -> Result<Value> {
    if p.schema_version != 1 {
        return Err("unsupported version");
    }
    let bps = p.target_bps.unwrap_or(3000);
    if !(1..=10000).contains(&bps) {
        return Err("invalid target");
    }
    let target = Ratio::int(bps)?.div(Ratio::int(10000)?)?;
    let graph = graph(&p.book)?;
    let r = graph.get(p.recipe_id.as_str()).ok_or("unknown recipe")?;
    p.serving.bridges.validate()?;
    measure(Some(&p.serving.quantity), &p.serving.unit)?;
    let factor = r.factor(
        Some(&p.serving.quantity),
        &p.serving.unit,
        &p.serving.bridges,
    )?;
    let food = scale(r.food, factor)?;
    let pkg = scale(r.packaging, factor)?;
    let price = food.map(|v| v.div(target)?.ceil()).transpose()?;
    let daily = p
        .scenario
        .map(|s| s.calculate(cents(food)?, cents(pkg)?, price, bps))
        .transpose()?;
    let mut batches = vec![];
    for recipe in &p.book.recipes {
        let b = &graph[recipe.id.as_str()];
        batches.push(json!({
            "id":recipe.id, "lines": b.lines,
            "foodCents":cents(b.food)?, "packagingCents":cents(b.packaging)?,
            "issues":b.issues, "provenance":b.provenance
        }));
    }
    Ok(
        json!({"recipeId":p.recipe_id,"batches":batches,"targetBps":bps,
        "portion":{"foodCents":cents(food)?,"packagingCents":cents(pkg)?,"totalCents":cents(plus(food,pkg)?)?,"targetPriceCents":price,"issues":r.issues,"provenance":r.provenance},
        "scenario":daily}),
    )
}

impl Scenario {
    fn calculate(
        self,
        food: Option<i64>,
        pkg: Option<i64>,
        target_price: Option<i64>,
        target_bps: i64,
    ) -> Result<Value> {
        // Validate supplied fields even when an unrelated quote is missing.
        for value in [
            self.fixed_per_day_cents,
            self.profit_per_day_cents,
            self.menu_price_cents,
        ]
        .into_iter()
        .flatten()
        {
            Ratio::int(value)?;
        }
        if self.fee_bps.is_some_and(|fee| !(0..10000).contains(&fee))
            || self.volume.is_some_and(|n| !(1..=1_000_000).contains(&n))
        {
            return Err("invalid fee or volume");
        }
        let mut result = self.daily(food, pkg, target_price)?;
        if let Some(menu) = self.menu_price_cents {
            // Whole cents that fit below the cap. A budget is not an observed cost.
            let budget = checked(i128::from(menu) * i128::from(target_bps) / 10000)?;
            result["menuPriceCents"] = json!(menu);
            result["foodBudgetCents"] = json!(budget);
            result["withinFoodTarget"] =
                json!(target_price.filter(|_| menu > 0).map(|price| menu >= price));
        }
        Ok(result)
    }

    fn daily(
        &self,
        food: Option<i64>,
        pkg: Option<i64>,
        target_price: Option<i64>,
    ) -> Result<Value> {
        let (Some(f), Some(p), Some(food_target), Some(fixed), Some(fee), Some(volume)) = (
            food,
            pkg,
            target_price,
            self.fixed_per_day_cents,
            self.fee_bps,
            self.volume,
        ) else {
            return Ok(
                json!({"suggestedPriceCents":null,"floorPriceCents":null,"foodTargetCents":null,"contributionCents":null,"dailyAfterFixedCents":null,"breakEvenUnits":null,"issues":["missing scenario inputs"]}),
            );
        };
        let overhead =
            Ratio::int(fixed)?.add(Ratio::int(self.profit_per_day_cents.unwrap_or(0))?)?;
        let base = Ratio::int(f)?.add(Ratio::int(p)?)?;
        let floor = base
            .add(overhead.div(Ratio::int(volume)?)?)?
            .mul(Ratio::int(10000)?)?
            .div(Ratio::int(10000 - fee)?)?
            .ceil()?;
        // Reuse the unrounded portion calculation for the target, even if
        // rounding the serving cost would move the price by a cent.
        let suggested = floor.max(food_target);
        let price = self.menu_price_cents.unwrap_or(suggested);
        Ratio::int(price)?;
        // Signed ten-thousandths of a cent. Round only after computing the day.
        let net =
            i128::from(price) * i128::from(10000 - fee) - (i128::from(f) + i128::from(p)) * 10000;
        let daily = net * i128::from(volume) - i128::from(fixed) * 10000;
        let round = |n: i128| checked((n + 5000).div_euclid(10000));
        let units = if net > 0 {
            Some(checked((i128::from(fixed) * 10000 + net - 1) / net)?)
        } else {
            None
        };
        Ok(
            json!({"suggestedPriceCents":suggested,"floorPriceCents":floor,"foodTargetCents":food_target,"dailyAfterFixedCents":round(daily)?,"contributionCents":round(net)?,"breakEvenUnits":units,"issues":[]}),
        )
    }
}
