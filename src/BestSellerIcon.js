import React from "react";
import Svg, { Path } from "react-native-svg";

// Native SVG equivalent of images/best-seller.svg. Keep the openings
// transparent so the medal works on either selected-tab background.
export function BestSellerIcon({ size = 24, color = "#000000" }) {
	return (
		<Svg width={size} height={size} viewBox="0 0 600 600" fill={color}>
			<Path d="M166 415 115 516Q110 528 123 526L191 520 231 569Q241 580 247 565L284 471Z" />
			<Path d="M434 415 485 516Q490 528 477 526L409 520 369 569Q359 580 353 565L316 471Z" />
			<Path fillRule="evenodd" d="M300 40a220 220 0 1 1 0 440 220 220 0 0 1 0-440Zm0 40a180 180 0 1 0 0 360 180 180 0 0 0 0-360Z" />
			<Path fillRule="evenodd" d="M300 120a140 140 0 1 1 0 280 140 140 0 0 1 0-280Z M280 180h40v160h-40v-100h-20q-27 0-10-24Z" />
		</Svg>
	);
}
