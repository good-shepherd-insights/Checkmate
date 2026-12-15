import { useDispatch } from "react-redux";
import { useNavigate } from "react-router-dom";
import { clearAuthState } from "@/Features/Auth/authSlice";

// Sign out here; /login then asks Beacon for a fresh sign-in
export const useSignOut = () => {
	const dispatch = useDispatch();
	const navigate = useNavigate();
	return () => {
		dispatch(clearAuthState());
		navigate("/login");
	};
};
