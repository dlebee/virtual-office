package google

func Fake(at string) { authAddress, tokenAddress = at+"/auth", at+"/token" }
