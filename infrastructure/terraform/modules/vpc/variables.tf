variable "project_name" {
  description = "Name of the project"
  type        = string
}

variable "cidr_block" {
  description = "CIDR block for VPC"
  type        = string
}

variable "zone_1" {
  description = "First availability zone"
  type        = string
  default     = "ap-south-1a"
}

variable "zone_2" {
  description = "Second availability zone"
  type        = string
  default     = "ap-south-1b"
}

variable "env" {
  description = "Environment name"
  type        = string
  default     = "dev"
}

variable "eks_name" {
  description = "EKS cluster name"
  type        = string
  default     = "cluster"
}