import { createFileRoute } from "@tanstack/react-router";
import { Dispatch } from "../components/Dispatch";
export const Route = createFileRoute("/_chat/dispatch")({ component: Dispatch });
