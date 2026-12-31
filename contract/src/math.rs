pub(crate) const UNIT: i128 = 10_000_000;
pub(crate) const DEPOSIT: i128 = 100 * UNIT;
pub(crate) const SUPPLY: i128 = 1_000_000_000 * UNIT;

pub(crate) fn cost(prefix: i128, n: i128, total: i128) -> i128 {
    let d = total.max(100);
    (prefix + n) * DEPOSIT / d - prefix * DEPOSIT / d
}
pub(crate) fn out(x: i128, y: i128, n: i128) -> i128 {
    assert!(n > 0 && n <= SUPPLY && x > 0 && y > 0);
    let net = n * 9975;
    y * net / (x * 10000 + net)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn rounding() {
        for a in 1..=100 {
            for b in 1..=100 {
                assert_eq!(
                    cost(0, a, a + b) + cost(a, b, a + b),
                    (a + b).min(100) * UNIT
                );
            }
        }
    }
    #[test]

    fn pool_invariant_both_directions() {
        let (mut x, mut y) = (180 * UNIT, 920_000_000 * UNIT);
        for i in 1..=3000 {
            let input = i * 12345;
            let output = out(x, y, input);
            assert!(output < y);
            assert!((x + input) * (y - output) >= x * y);
            (x, y) = (y - output, x + input);
        }
    }
    #[test]
    fn large_inputs_fit_i128() {
        let received = out(DEPOSIT, SUPPLY, SUPPLY - DEPOSIT);
        assert!(received > 0 && received < SUPPLY);
        assert_eq!(cost(0, 0, 0), 0);
        let max_lots = u32::MAX as i128 * 100;
        assert_eq!(
            cost(0, max_lots - 100, max_lots) + cost(max_lots - 100, 100, max_lots),
            DEPOSIT
        );
    }
}
