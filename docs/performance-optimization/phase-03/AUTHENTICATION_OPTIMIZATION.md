# Authentication Optimization

Replaced sequential `RevokedToken.exists` + `User.findById` + `.populate('branchId')` + `.populate('tenantId')` (with branding/logo fields) + sequential `CustomRole.findOne` with **2 parallel DB operations**: `RevokedToken.exists` + lean `User.aggregate` (`$project` + `$lookup` `tenants` status/name/slug + conditional `$lookup` `customroles`).
