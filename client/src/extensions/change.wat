(module
  (func (export "change") (param $now f64) (param $then f64) (result f64)
    (f64.mul (f64.sub (f64.div (local.get $now) (local.get $then)) (f64.const 1)) (f64.const 100))))
