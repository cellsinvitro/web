/** Only the one function used; avoids another package just for types. */
declare module "qrcode" {
  const QRCode: {
    toDataURL(text: string, options?: { margin?: number; width?: number }): Promise<string>;
  };
  export default QRCode;
}
