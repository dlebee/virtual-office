(module
  (import "office" "memory" (memory 32 32))
  (data $url "https://example.org/office/today")
  (func (export "request") (param i32) (result i32)
    (memory.init $url (i32.const 0) (i32.const 0) (i32.const 32))
    (i32.const 32))
  (func (export "render") (param $len i32) (result i32)
    ;; Display a short JSON string without the surrounding quotes.
    (memory.copy (i32.const 0) (i32.const 1) (i32.sub (local.get $len) (i32.const 2)))
    (i32.sub (local.get $len) (i32.const 2))))
