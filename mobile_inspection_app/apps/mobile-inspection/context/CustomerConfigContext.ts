import { createContext, useContext } from "react";
import { SERVICE_SHOP_DEFAULT, type CustomerConfig } from "@brakewise/shared";

export const CustomerConfigContext = createContext<CustomerConfig>(SERVICE_SHOP_DEFAULT);
export const useCustomerConfig = () => useContext(CustomerConfigContext);
