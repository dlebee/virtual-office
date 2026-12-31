(module
  ;; The minute of the day somewhere: minutes since 1970 in UTC, and how many minutes that place is ahead of UTC.
  (func (export "minute") (param $utc f64) (param $ahead f64) (result f64)
    (local $there f64)
    (local.set $there (f64.floor (f64.add (local.get $utc) (local.get $ahead))))
    (f64.sub (local.get $there) (f64.mul (f64.floor (f64.div (local.get $there) (f64.const 1440))) (f64.const 1440)))))
