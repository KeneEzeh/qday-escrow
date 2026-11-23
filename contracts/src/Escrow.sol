// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";

/// @title Escrow
/// @notice Holds tUSD8 invoices between a buyer and a seller. Release,
/// refund, and dispute logic will be added in later steps.
contract Escrow {
    using SafeERC20 for IERC20;

    /// @notice Lifecycle of a single invoice.
    enum InvoiceStatus {
        None,
        Created,
        Paid,
        Released,
        Refunded,
        Disputed
    }

    /// @notice On-chain record of one escrowed payment.
    struct Invoice {
        address seller;
        address buyer;
        uint256 amount;
        InvoiceStatus status;
        uint256 createdAt;
        uint256 paidAt;
    }

    /// @notice ERC-20 token used for all invoices (e.g. tUSD8). Set once at deploy.
    IERC20 public immutable token;

    /// @notice Next invoice id to assign. Starts at 1; increment when creating invoices.
    uint256 public nextInvoiceId = 1;

    /// @notice Invoice id => invoice data.
    mapping(uint256 => Invoice) public invoices;

    error ZeroAddress();
    error InvalidTokenAddress();
    error InvalidBuyer();
    error SelfInvoice();
    error InvalidAmount();
    error InvalidInvoice();
    error UnauthorizedPayer();

    event InvoiceCreated(uint256 indexed invoiceId, address indexed seller, address indexed buyer, uint256 amount);
    event InvoicePaid(uint256 indexed invoiceId, address indexed buyer, uint256 amount);
    event InvoiceReleased(uint256 indexed invoiceId, address indexed seller, uint256 amount);
    event InvoiceRefunded(uint256 indexed invoiceId, address indexed buyer, uint256 amount);
    event InvoiceDisputed(uint256 indexed invoiceId);

    /// @param token_ ERC-20 token address used by this escrow. Must be a deployed contract.
    constructor(address token_) {
        if (token_ == address(0)) revert ZeroAddress();
        if (token_.code.length == 0) revert InvalidTokenAddress();
        token = IERC20(token_);
    }

    /// @notice Seller creates an invoice for `buyer` to pay `amount` of `token`.
    /// @return invoiceId The id assigned to the new invoice.
    function createInvoice(address buyer, uint256 amount) external returns (uint256 invoiceId) {
        if (buyer == address(0)) revert InvalidBuyer();
        if (buyer == msg.sender) revert SelfInvoice();
        if (amount == 0) revert InvalidAmount();

        invoiceId = nextInvoiceId;
        invoices[invoiceId] = Invoice({
            seller: msg.sender,
            buyer: buyer,
            amount: amount,
            status: InvoiceStatus.Created,
            createdAt: block.timestamp,
            paidAt: 0
        });
        nextInvoiceId = invoiceId + 1;

        emit InvoiceCreated(invoiceId, msg.sender, buyer, amount);
    }

    /// @notice Buyer pays a Created invoice. Tokens move from the buyer to this contract.
    function payInvoice(uint256 invoiceId) external {
        Invoice storage invoice = invoices[invoiceId];

        if (invoice.status != InvoiceStatus.Created) revert InvalidInvoice();
        if (msg.sender != invoice.buyer) revert UnauthorizedPayer();

        uint256 amount = invoice.amount;
        invoice.status = InvoiceStatus.Paid;
        invoice.paidAt = block.timestamp;

        token.safeTransferFrom(msg.sender, address(this), amount);

        emit InvoicePaid(invoiceId, msg.sender, amount);
    }
}
